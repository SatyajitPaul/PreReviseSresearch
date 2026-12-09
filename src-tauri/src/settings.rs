//! App-level settings stored in the OS config dir (not in the library folder).
//!
//! Debug and test builds are isolated from the installed production app:
//! - Production (release): `<config_dir>/PreReviseResearch/settings.json`
//! - Debug (`pnpm tauri dev` / `cargo run`): `<config_dir>/PreReviseResearch-Dev/settings.json`
//! - Unit tests (`cargo test`): `<temp_dir>/PreReviseResearch-Test/settings.json`
//! - Override (any build): `PRR_CONFIG_DIR=/path/to/dir`

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

pub const PROD_DIR_NAME: &str = "PreReviseResearch";
pub const DEV_DIR_NAME: &str = "PreReviseResearch-Dev";
pub const TEST_DIR_NAME: &str = "PreReviseResearch-Test";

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
    /// M10. Owned by the assistant_* commands; `merged_from_ui` keeps the stored value.
    pub paper_intelligence: crate::assistant::types::PaperIntelligenceSettings,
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
            paper_intelligence: Default::default(),
        }
    }
}

fn resolve_settings_path(
    base_config_dir: Option<PathBuf>,
    temp_dir: PathBuf,
    override_dir: Option<PathBuf>,
    is_debug: bool,
    is_test: bool,
) -> PathBuf {
    if let Some(dir) = override_dir.filter(|p| !p.as_os_str().is_empty()) {
        return dir.join("settings.json");
    }
    if is_test {
        return temp_dir.join(TEST_DIR_NAME).join("settings.json");
    }
    let dir_name = if is_debug {
        DEV_DIR_NAME
    } else {
        PROD_DIR_NAME
    };
    base_config_dir
        .unwrap_or(temp_dir)
        .join(dir_name)
        .join("settings.json")
}

fn production_settings_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(PROD_DIR_NAME)
        .join("settings.json")
}

fn path() -> PathBuf {
    let override_dir = std::env::var_os("PRR_CONFIG_DIR").map(PathBuf::from);
    resolve_settings_path(
        dirs::config_dir(),
        std::env::temp_dir(),
        override_dir,
        cfg!(debug_assertions),
        cfg!(test),
    )
}

/// Folder holding the isolated `settings.json` (Prod / Dev / Test / `PRR_CONFIG_DIR`).
/// App-owned data that must follow the same isolation (e.g. Paper Intelligence models) lives here.
pub fn config_dir() -> PathBuf {
    path()
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(std::env::temp_dir)
}

fn load_from(p: &Path) -> Option<Settings> {
    fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
}

fn normalize_for_compare(p: &Path) -> PathBuf {
    let resolved = fs::canonicalize(p).unwrap_or_else(|_| {
        let mut out = PathBuf::new();
        for comp in p.components() {
            match comp {
                Component::CurDir => {}
                Component::ParentDir => {
                    out.pop();
                }
                other => out.push(other.as_os_str()),
            }
        }
        out
    });
    if cfg!(windows) {
        let s = resolved.to_string_lossy();
        let trimmed = s.strip_prefix(r"\\?\").unwrap_or(&s);
        PathBuf::from(trimmed.to_lowercase())
    } else {
        resolved
    }
}

fn is_same_or_nested(candidate: &Path, prod_root: &Path) -> bool {
    let cand = normalize_for_compare(candidate);
    let prod = normalize_for_compare(prod_root);
    !prod.as_os_str().is_empty() && (cand == prod || cand.starts_with(&prod))
}

fn check_not_in_production_libraries(candidate: &Path, prod_paths: &[String]) -> AppResult<()> {
    for raw in prod_paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if is_same_or_nested(candidate, Path::new(trimmed)) {
            return Err(AppError::msg(
                "This folder belongs to your installed production PreReviseResearch library. \
                 Open a separate test library folder in debug mode (or set PRR_ALLOW_PROD_LIBRARY=1 to override).",
            ));
        }
    }
    Ok(())
}

/// In debug builds, refuse to open a library folder currently registered in the
/// installed production app's `settings.json`, so development/testing never
/// modifies or locks active research data. Set `PRR_ALLOW_PROD_LIBRARY=1` to override.
pub fn guard_not_production_library(candidate: &Path) -> AppResult<()> {
    if !cfg!(debug_assertions) || cfg!(test) {
        return Ok(());
    }
    if std::env::var("PRR_ALLOW_PROD_LIBRARY").as_deref() == Ok("1") {
        return Ok(());
    }
    let Some(prod) = load_from(&production_settings_path()) else {
        return Ok(());
    };
    let mut prod_paths = Vec::new();
    if let Some(active) = prod.library_path {
        prod_paths.push(active);
    }
    prod_paths.extend(prod.recent_libraries);
    check_not_in_production_libraries(candidate, &prod_paths)
}

impl Settings {
    pub fn load() -> Self {
        load_from(&path()).unwrap_or_default()
    }

    pub fn save(&self) -> AppResult<()> {
        let p = path();
        if let Some(dir) = p.parent() {
            fs::create_dir_all(dir)?;
        }
        let json = serde_json::to_string_pretty(self)?;
        let tmp = p.with_file_name(format!(".settings.{}.tmp", std::process::id()));
        fs::write(&tmp, json)?;
        if let Err(e) = fs::rename(&tmp, &p) {
            let _ = fs::remove_file(&tmp);
            return Err(e.into());
        }
        Ok(())
    }

    /// Apply settings sent by the Settings page: take every UI-editable field from `incoming`
    /// but keep the fields the UI must not clobber (library path, recent libraries and the
    /// Paper Intelligence block, which only the assistant_* commands change).
    pub fn merged_from_ui(&self, incoming: Settings) -> Settings {
        Settings {
            library_path: self.library_path.clone(),
            recent_libraries: self.recent_libraries.clone(),
            paper_intelligence: self.paper_intelligence.clone(),
            ..incoming
        }
    }

    pub fn remember_library(&mut self, root: &str) {
        self.library_path = Some(root.to_string());
        self.recent_libraries.retain(|r| r != root);
        self.recent_libraries.insert(0, root.to_string());
        self.recent_libraries.truncate(8);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_paths_isolate_dev_and_test_from_prod() {
        let cfg = Some(PathBuf::from("/cfg"));
        let tmp = PathBuf::from("/tmp");

        let prod = resolve_settings_path(cfg.clone(), tmp.clone(), None, false, false);
        let dev = resolve_settings_path(cfg.clone(), tmp.clone(), None, true, false);
        let test = resolve_settings_path(cfg.clone(), tmp.clone(), None, true, true);
        let custom = resolve_settings_path(
            cfg,
            tmp,
            Some(PathBuf::from("/custom-profile")),
            true,
            true,
        );

        assert_eq!(prod, PathBuf::from("/cfg/PreReviseResearch/settings.json"));
        assert_eq!(dev, PathBuf::from("/cfg/PreReviseResearch-Dev/settings.json"));
        assert_eq!(test, PathBuf::from("/tmp/PreReviseResearch-Test/settings.json"));
        assert_eq!(custom, PathBuf::from("/custom-profile/settings.json"));
        assert_ne!(prod, dev);
        assert_ne!(prod, test);
        assert_ne!(dev, test);
    }

    #[test]
    fn prod_library_guard_blocks_exact_and_nested_paths_but_allows_siblings() {
        let dir = tempfile::tempdir().unwrap();
        let prod_lib = dir.path().join("ResearchLibrary");
        let nested = prod_lib.join("projects");
        let sibling = dir.path().join("TestLibrary");
        let similar_prefix = dir.path().join("ResearchLibrary-Dev");
        fs::create_dir_all(&nested).unwrap();
        fs::create_dir_all(&sibling).unwrap();
        fs::create_dir_all(&similar_prefix).unwrap();

        let prod_list = vec![prod_lib.to_string_lossy().into_owned()];

        assert!(check_not_in_production_libraries(&prod_lib, &prod_list).is_err());
        assert!(check_not_in_production_libraries(&nested, &prod_list).is_err());
        assert!(check_not_in_production_libraries(&sibling, &prod_list).is_ok());
        assert!(check_not_in_production_libraries(&similar_prefix, &prod_list).is_ok());
    }
}
