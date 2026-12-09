//! Data layout under the isolated config dir (contract §16.2).
use super::*;

/// `<config_dir>/paper-intelligence` where `<config_dir>` is the parent of the
/// isolated settings.json (Dev / Test / PRR_CONFIG_DIR respected).
pub fn data_dir() -> PathBuf {
    crate::settings::config_dir().join("paper-intelligence")
}

/// `data_dir()/models`
pub fn models_dir() -> PathBuf {
    data_dir().join("models")
}

/// `data_dir()/runtime/<runtime_id>`
pub fn runtime_dir(runtime_id: &str) -> PathBuf {
    data_dir().join("runtime").join(runtime_id)
}

/// Recursive size of a directory in bytes (0 if missing). Symlinks are not followed.
pub fn dir_size(p: &Path) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(p) else {
        return 0;
    };
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() {
        return 0;
    }
    let Ok(entries) = std::fs::read_dir(p) else {
        return 0;
    };
    entries.flatten().map(|e| dir_size(&e.path())).sum()
}
