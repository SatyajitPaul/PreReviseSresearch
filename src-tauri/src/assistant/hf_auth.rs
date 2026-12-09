//! User-owned Hugging Face token resolution and storage for faster, authenticated model downloads.
//!
//! Never embeds or ships any developer/app token. Only uses:
//! 1. A token explicitly saved by the user in `<config_dir>/hf_auth.json` (mode 0600 on Unix,
//!    never synced with the library folder).
//! 2. Existing user system credentials (`HF_TOKEN` / `HUGGING_FACE_HUB_TOKEN` env var or the
//!    standard Hugging Face CLI cache file `~/.cache/huggingface/token` / `$HF_HOME/token`).

use super::*;
use serde::{Deserialize, Serialize};
use std::fs;
use std::time::Duration;

const HF_WHOAMI_URL: &str = "https://huggingface.co/api/whoami-v2";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct StoredHfAuth {
    token: Option<String>,
    username: Option<String>,
}

fn auth_path() -> PathBuf {
    crate::settings::config_dir().join("hf_auth.json")
}

fn load_saved() -> StoredHfAuth {
    fs::read_to_string(auth_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_stored(auth: &StoredHfAuth) -> AppResult<()> {
    let p = auth_path();
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = p.with_file_name(format!(".hf_auth.{}.tmp", std::process::id()));
    let content = serde_json::to_string_pretty(auth)?;
    fs::write(&tmp, content)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    if let Err(e) = fs::rename(&tmp, &p) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

/// Read the user's system Hugging Face token from standard env vars or CLI cache files.
/// Returns `None` in unit tests so tests are deterministic and never depend on developer state.
fn read_system_token() -> Option<String> {
    if cfg!(test) {
        return None;
    }
    for var in ["HF_TOKEN", "HUGGING_FACE_HUB_TOKEN"] {
        if let Ok(v) = std::env::var(var) {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    for candidate in system_token_candidates() {
        if let Ok(raw) = fs::read_to_string(&candidate) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn system_token_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(hf_home) = std::env::var_os("HF_HOME").filter(|v| !v.is_empty()) {
        out.push(PathBuf::from(hf_home).join("token"));
    }
    if let Some(xdg) = std::env::var_os("XDG_CACHE_HOME").filter(|v| !v.is_empty()) {
        out.push(PathBuf::from(xdg).join("huggingface").join("token"));
    }
    if let Some(home) = dirs::home_dir() {
        out.push(home.join(".cache").join("huggingface").join("token"));
        out.push(home.join(".huggingface").join("token"));
    }
    out
}

/// Resolve the active user token (saved in app first, then system env / HF CLI login).
pub fn resolve_token() -> Option<String> {
    if let Some(tok) = load_saved()
        .token
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
    {
        return Some(tok);
    }
    read_system_token()
}

/// Current Hugging Face authentication status (never exposes the raw token to the frontend).
pub fn status() -> HfAuthStatus {
    let saved = load_saved();
    if saved.token.as_deref().is_some_and(|t| !t.trim().is_empty()) {
        return HfAuthStatus {
            connected: true,
            source: HfAuthSource::Saved,
            username: saved.username,
        };
    }
    if read_system_token().is_some() {
        return HfAuthStatus {
            connected: true,
            source: HfAuthSource::System,
            username: None,
        };
    }
    HfAuthStatus {
        connected: false,
        source: HfAuthSource::None,
        username: None,
    }
}

/// True only for exact `https://huggingface.co/...` URLs (so Bearer tokens are never sent
/// to GitHub or third-party presigned CDN hosts).
pub fn is_hf_hub_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("https://huggingface.co/")
}

/// Validate a user-provided Hugging Face access token via `/api/whoami-v2`, save it locally
/// in the OS config directory (`hf_auth.json`), and return the updated status.
pub async fn set_token(raw_token: &str) -> AppResult<HfAuthStatus> {
    let token = raw_token.trim();
    if token.is_empty() {
        return Err(AppError::msg("Paste your Hugging Face access token first."));
    }
    if token.len() < 10 || token.contains(char::is_whitespace) {
        return Err(AppError::msg(
            "That doesn't look like a valid Hugging Face token (usually starts with hf_).",
        ));
    }

    let client = reqwest::Client::builder()
        .user_agent(concat!("PreReviseResearch/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(20))
        .build()?;

    let resp = client
        .get(HF_WHOAMI_URL)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| AppError::msg(format!("Couldn't reach huggingface.co to verify your token: {e}")))?;

    if resp.status() == reqwest::StatusCode::UNAUTHORIZED || resp.status() == reqwest::StatusCode::FORBIDDEN {
        return Err(AppError::msg(
            "Hugging Face rejected this token. Check that you copied a valid Read token from huggingface.co/settings/tokens.",
        ));
    }
    if !resp.status().is_success() {
        return Err(AppError::msg(format!(
            "Couldn't verify Hugging Face token (HTTP {}).",
            resp.status().as_u16()
        )));
    }

    let json: serde_json::Value = resp.json().await.unwrap_or_default();
    let username = json
        .get("name")
        .and_then(|v| v.as_str())
        .or_else(|| json.get("fullname").and_then(|v| v.as_str()))
        .map(|s| s.to_string());

    save_stored(&StoredHfAuth {
        token: Some(token.to_string()),
        username: username.clone(),
    })?;

    Ok(HfAuthStatus {
        connected: true,
        source: HfAuthSource::Saved,
        username,
    })
}

/// Remove the user-saved Hugging Face token from `<config_dir>/hf_auth.json`.
pub fn clear_token() -> AppResult<HfAuthStatus> {
    let p = auth_path();
    match fs::remove_file(&p) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.into()),
    }
    Ok(status())
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn hf_hub_url_scoping_is_strict() {
        assert!(is_hf_hub_url("https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/a.gguf"));
        assert!(is_hf_hub_url("HTTPS://HuggingFace.co/unsloth/Qwen3-0.6B-GGUF/resolve/abc/x.gguf"));
        assert!(!is_hf_hub_url("https://github.com/ggml-org/llama.cpp/releases/download/b1/a.zip"));
        assert!(!is_hf_hub_url("https://huggingface.co.evil.com/file.gguf"));
        assert!(!is_hf_hub_url("https://cdn-lfs-us-1.hf.co/repos/abc/def"));
        assert!(!is_hf_hub_url("http://huggingface.co/file.gguf"));
    }

    #[test]
    fn saved_token_round_trip_and_clear() {
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("PRR_CONFIG_DIR", dir.path());
        assert_eq!(status().source, HfAuthSource::None);
        assert!(!status().connected);

        save_stored(&StoredHfAuth {
            token: Some("hf_test_token_12345".into()),
            username: Some("alice".into()),
        })
        .unwrap();

        let st = status();
        assert!(st.connected);
        assert_eq!(st.source, HfAuthSource::Saved);
        assert_eq!(st.username.as_deref(), Some("alice"));
        assert_eq!(resolve_token().as_deref(), Some("hf_test_token_12345"));

        let cleared = clear_token().unwrap();
        assert!(!cleared.connected);
        assert_eq!(cleared.source, HfAuthSource::None);
        assert!(resolve_token().is_none());
        std::env::remove_var("PRR_CONFIG_DIR");
    }
}
