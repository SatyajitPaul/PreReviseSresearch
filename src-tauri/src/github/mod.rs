//! Professor-friendly GitHub collaboration over HTTPS REST & Git Data API.
//!
//! Zero external `git` CLI required: authentication, repository browsing,
//! invitations, collaborator management, 3-way sync, commit history, visual
//! diffs, revision diff PDFs, and commit restores all talk directly to GitHub
//! via `reqwest::Client`, while local backups use `crate::tracker::snapshots`.

pub mod merge;

use crate::error::{AppError, AppResult};
use crate::projects::{rel_path, safe_join, Project};
use crate::settings::{DEV_DIR_NAME, PROD_DIR_NAME, TEST_DIR_NAME};
use crate::tracker::latexdiff::{generate_latex_diff, RevisionDiffResult};
use crate::tracker::snapshots::{self, FileDiff, Snapshot};
use merge::{base64_decode, base64_encode, diff_file_maps, is_binary, merge3, Merge3Outcome};
use once_cell::sync::Lazy;
use regex::Regex;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT, AUTHORIZATION, USER_AGENT};
use reqwest::{Client, Response, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

const GITHUB_API: &str = "https://api.github.com";
const GITHUB_USER_AGENT: &str = "PreReviseResearch/0.2";
const GITHUB_API_VERSION: &str = "2022-11-28";
const MAX_SYNC_FILE_BYTES: u64 = 15 * 1024 * 1024;
const BLOB_FETCH_BATCH: usize = 6;
const MAX_INCLUDE_DEPTH: usize = 4;

static INCLUDE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\(input|include)\s*\{([^}]+)\}").unwrap());
static TITLE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\title(?:\[[^\]]*\])?\{([^}]+)\}").unwrap());

// ---------- Public IPC DTOs (exact match with src/lib/types.ts) ----------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitHubUser {
    pub login: String,
    pub name: String,
    pub avatar_url: String,
    pub email: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubAuthStatus {
    pub signed_in: bool,
    pub user: Option<GitHubUser>,
    pub has_client_id: bool,
    pub client_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubDeviceStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubDevicePoll {
    /// "pending" | "slow_down" | "authorized" | "expired" | "denied"
    pub status: String,
    pub user: Option<GitHubUser>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRepoSummary {
    pub owner: String,
    pub name: String,
    pub full_name: String,
    pub private: bool,
    pub default_branch: String,
    pub description: String,
    pub updated_at: String,
    pub html_url: String,
    pub is_collaborator: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubCollaborator {
    pub login: String,
    pub avatar_url: String,
    pub role_name: String,
    pub pending: bool,
    pub invitation_id: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubInvitation {
    pub id: u64,
    pub repo_owner: String,
    pub repo_name: String,
    pub repo_full_name: String,
    pub private: bool,
    pub inviter_login: String,
    pub inviter_avatar_url: String,
    pub created_at: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubCommitEntry {
    pub sha: String,
    pub short_sha: String,
    pub message: String,
    pub author_name: String,
    pub author_login: String,
    pub author_avatar_url: String,
    pub at: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncConflict {
    pub path: String,
    pub base_content: String,
    pub local_content: String,
    pub remote_content: String,
    pub remote_author: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictResolution {
    pub path: String,
    /// "mine" | "theirs" | "both"
    pub choice: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubSyncResult {
    /// "up_to_date" | "pushed" | "pulled" | "merged" | "conflict"
    pub status: String,
    pub new_sha: Option<String>,
    pub summary: String,
    pub files_updated: Vec<String>,
    pub files_pushed: Vec<String>,
    pub conflicts: Vec<SyncConflict>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubImportResult {
    pub project: Project,
    pub files_imported: usize,
    pub bib_imported_count: usize,
    pub detected_main_file: String,
}

// ---------- Auth Store (OS config dir, isolated from synced library) ----------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct StoredAuth {
    token: Option<String>,
    user: Option<GitHubUser>,
    client_id: String,
}

fn resolve_auth_path(
    base_config_dir: Option<PathBuf>,
    temp_dir: PathBuf,
    override_dir: Option<PathBuf>,
    is_debug: bool,
    is_test: bool,
) -> PathBuf {
    if let Some(dir) = override_dir.filter(|p| !p.as_os_str().is_empty()) {
        return dir.join("github_auth.json");
    }
    if is_test {
        return temp_dir.join(TEST_DIR_NAME).join("github_auth.json");
    }
    let dir_name = if is_debug {
        DEV_DIR_NAME
    } else {
        PROD_DIR_NAME
    };
    base_config_dir
        .unwrap_or(temp_dir)
        .join(dir_name)
        .join("github_auth.json")
}

fn auth_path() -> PathBuf {
    let override_dir = std::env::var_os("PRR_CONFIG_DIR").map(PathBuf::from);
    resolve_auth_path(
        dirs::config_dir(),
        std::env::temp_dir(),
        override_dir,
        cfg!(debug_assertions),
        cfg!(test),
    )
}

fn load_auth() -> StoredAuth {
    let p = auth_path();
    fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_auth(auth: &StoredAuth) -> AppResult<()> {
    let p = auth_path();
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir)?;
    }
    let content = serde_json::to_string_pretty(auth)?;
    fs::write(&p, content)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&p, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn effective_client_id(auth: &StoredAuth) -> String {
    let saved = auth.client_id.trim();
    if !saved.is_empty() {
        return saved.to_string();
    }
    if let Ok(env_id) = std::env::var("PRR_GITHUB_CLIENT_ID") {
        let trimmed = env_id.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    option_env!("PRR_GITHUB_CLIENT_ID")
        .unwrap_or("")
        .trim()
        .to_string()
}

pub fn optional_token() -> Option<String> {
    load_auth()
        .token
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
}

pub fn require_token() -> AppResult<(String, Option<GitHubUser>)> {
    let auth = load_auth();
    let token = auth
        .token
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .ok_or_else(|| AppError::msg("Please sign in to GitHub first."))?;
    Ok((token, auth.user))
}

// ---------- HTTP Client & GitHub API Helpers ----------

fn http_client() -> AppResult<Client> {
    static CLIENT: once_cell::sync::Lazy<Result<Client, String>> = once_cell::sync::Lazy::new(|| {
        let mut headers = HeaderMap::new();
        headers.insert(USER_AGENT, HeaderValue::from_static(GITHUB_USER_AGENT));
        headers.insert(
            HeaderName::from_static("x-github-api-version"),
            HeaderValue::from_static(GITHUB_API_VERSION),
        );
        Client::builder()
            .default_headers(headers)
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(|e| e.to_string())
    });
    CLIENT.clone().map_err(AppError::msg)
}

fn api_headers(token: Option<&str>) -> AppResult<HeaderMap> {
    let mut headers = HeaderMap::new();
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/vnd.github+json"),
    );
    if let Some(tok) = token {
        let val = HeaderValue::from_str(&format!("Bearer {tok}"))
            .map_err(|_| AppError::msg("Invalid GitHub access token characters."))?;
        headers.insert(AUTHORIZATION, val);
    }
    Ok(headers)
}

async fn check_github_response(resp: Response, context: &str) -> AppResult<Response> {
    let status = resp.status();
    if status.is_success() {
        return Ok(resp);
    }
    let body = resp.text().await.unwrap_or_default();
    let parsed: Option<Value> = serde_json::from_str(&body).ok();
    let api_msg = parsed
        .as_ref()
        .and_then(|v| v.get("message").and_then(Value::as_str))
        .unwrap_or("")
        .to_string();
    let detail_msg = parsed
        .as_ref()
        .and_then(|v| v.get("errors").and_then(Value::as_array))
        .and_then(|arr| arr.first())
        .and_then(|e| e.get("message").and_then(Value::as_str))
        .unwrap_or("")
        .to_string();

    let friendly = match status {
        StatusCode::UNAUTHORIZED => {
            "GitHub authentication expired or is invalid. Please sign in again.".to_string()
        }
        StatusCode::FORBIDDEN => {
            if api_msg.to_ascii_lowercase().contains("rate limit") {
                "GitHub API rate limit reached. Sign in with GitHub or try again shortly."
                    .to_string()
            } else if !api_msg.is_empty() {
                format!("GitHub permission denied ({context}): {api_msg}")
            } else {
                format!("GitHub permission denied ({context}). Check repository permissions.")
            }
        }
        StatusCode::NOT_FOUND => {
            format!("Not found on GitHub ({context}). Check the repository name and your access.")
        }
        StatusCode::UNPROCESSABLE_ENTITY => {
            if !detail_msg.is_empty() {
                format!("{api_msg}: {detail_msg}")
            } else if !api_msg.is_empty() {
                api_msg
            } else {
                format!("GitHub rejected the request ({context}).")
            }
        }
        _ => {
            if !api_msg.is_empty() {
                format!("GitHub error ({status}) while {context}: {api_msg}")
            } else {
                format!("GitHub error ({status}) while {context}.")
            }
        }
    };
    Err(AppError::msg(friendly))
}

fn percent_encode_segment(seg: &str) -> String {
    let mut out = String::with_capacity(seg.len());
    for b in seg.bytes() {
        let unreserved = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');
        if unreserved {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn percent_encode_path(path: &str) -> String {
    path.split('/')
        .map(percent_encode_segment)
        .collect::<Vec<_>>()
        .join("/")
}

// ---------- Authentication ----------

pub fn auth_status() -> GitHubAuthStatus {
    let auth = load_auth();
    let client_id = effective_client_id(&auth);
    let signed_in = auth
        .token
        .as_deref()
        .map(str::trim)
        .is_some_and(|t| !t.is_empty());
    GitHubAuthStatus {
        signed_in,
        user: if signed_in { auth.user } else { None },
        has_client_id: !client_id.is_empty(),
        client_id,
    }
}

pub fn set_client_id(client_id: &str) -> AppResult<GitHubAuthStatus> {
    let mut auth = load_auth();
    auth.client_id = client_id.trim().to_string();
    save_auth(&auth)?;
    Ok(auth_status())
}

pub async fn start_device_login() -> AppResult<GitHubDeviceStart> {
    let auth = load_auth();
    let cid = effective_client_id(&auth);
    if cid.is_empty() {
        return Err(AppError::msg(
            "No GitHub OAuth Client ID is configured. Enter an OAuth App Client ID or sign in with a Personal Access Token.",
        ));
    }

    let client = http_client()?;
    let resp = client
        .post("https://github.com/login/device/code")
        .header(ACCEPT, "application/json")
        .json(&json!({
            "client_id": cid,
            "scope": "repo read:user user:email"
        }))
        .send()
        .await?;

    let status = resp.status();
    let v: Value = resp.json().await?;
    if !status.is_success() || v.get("error").is_some() {
        let err = v
            .get("error_description")
            .or_else(|| v.get("error"))
            .and_then(Value::as_str)
            .unwrap_or("Could not start GitHub device login.");
        return Err(AppError::msg(err));
    }

    let device_code = v
        .get("device_code")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::msg("Missing device_code in GitHub response"))?
        .to_string();
    let user_code = v
        .get("user_code")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::msg("Missing user_code in GitHub response"))?
        .to_string();
    let verification_uri = v
        .get("verification_uri")
        .and_then(Value::as_str)
        .unwrap_or("https://github.com/login/device")
        .to_string();
    let expires_in = v.get("expires_in").and_then(Value::as_u64).unwrap_or(900);
    let interval = v.get("interval").and_then(Value::as_u64).unwrap_or(5);

    Ok(GitHubDeviceStart {
        device_code,
        user_code,
        verification_uri,
        expires_in,
        interval,
    })
}

pub async fn poll_device_login(device_code: &str) -> AppResult<GitHubDevicePoll> {
    let auth = load_auth();
    let cid = effective_client_id(&auth);
    if cid.is_empty() {
        return Err(AppError::msg("No GitHub OAuth Client ID is configured."));
    }

    let client = http_client()?;
    let resp = client
        .post("https://github.com/login/oauth/access_token")
        .header(ACCEPT, "application/json")
        .json(&json!({
            "client_id": cid,
            "device_code": device_code.trim(),
            "grant_type": "urn:ietf:params:oauth:grant-type:device_code"
        }))
        .send()
        .await?;

    let v: Value = resp.json().await?;
    if let Some(token) = v
        .get("access_token")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
    {
        let user = fetch_authenticated_user(token).await?;
        let mut stored = load_auth();
        stored.token = Some(token.to_string());
        stored.user = Some(user.clone());
        save_auth(&stored)?;
        return Ok(GitHubDevicePoll {
            status: "authorized".into(),
            user: Some(user),
            error: None,
        });
    }

    let err_code = v.get("error").and_then(Value::as_str).unwrap_or("");
    let err_desc = v
        .get("error_description")
        .and_then(Value::as_str)
        .map(String::from);

    let (status, error) = match err_code {
        "authorization_pending" => ("pending".into(), None),
        "slow_down" => ("slow_down".into(), None),
        "expired_token" => (
            "expired".into(),
            Some(err_desc.unwrap_or_else(|| "The sign-in code expired. Please try again.".into())),
        ),
        "access_denied" => (
            "denied".into(),
            Some(err_desc.unwrap_or_else(|| "GitHub sign-in was cancelled.".into())),
        ),
        other => (
            "denied".into(),
            Some(err_desc.unwrap_or_else(|| {
                if other.is_empty() {
                    "Unexpected response from GitHub.".into()
                } else {
                    other.to_string()
                }
            })),
        ),
    };

    Ok(GitHubDevicePoll {
        status,
        user: None,
        error,
    })
}

pub async fn sign_in_with_token(token: &str) -> AppResult<GitHubAuthStatus> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err(AppError::msg("Please paste a GitHub Personal Access Token."));
    }
    let user = fetch_authenticated_user(trimmed).await?;
    let mut stored = load_auth();
    stored.token = Some(trimmed.to_string());
    stored.user = Some(user);
    save_auth(&stored)?;
    Ok(auth_status())
}

pub fn sign_out() -> AppResult<()> {
    let mut stored = load_auth();
    stored.token = None;
    stored.user = None;
    save_auth(&stored)
}

async fn fetch_authenticated_user(token: &str) -> AppResult<GitHubUser> {
    let client = http_client()?;
    let headers = api_headers(Some(token))?;
    let resp = client
        .get(format!("{GITHUB_API}/user"))
        .headers(headers.clone())
        .send()
        .await?;
    let resp = check_github_response(resp, "fetching GitHub profile").await?;
    let v: Value = resp.json().await?;

    let login = v
        .get("login")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::msg("GitHub user response missing login"))?
        .to_string();
    let name = v
        .get("name")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&login)
        .to_string();
    let avatar_url = v
        .get("avatar_url")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let mut email = v
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();

    if email.is_empty() {
        // Best-effort lookup of primary verified email; fine if token omits user:email.
        if let Ok(eresp) = client
            .get(format!("{GITHUB_API}/user/emails"))
            .headers(headers)
            .send()
            .await
        {
            if eresp.status().is_success() {
                if let Ok(list) = eresp.json::<Vec<Value>>().await {
                    if let Some(primary) = list
                        .iter()
                        .find(|e| e.get("primary").and_then(Value::as_bool) == Some(true))
                        .or_else(|| list.first())
                    {
                        if let Some(addr) = primary.get("email").and_then(Value::as_str) {
                            email = addr.to_string();
                        }
                    }
                }
            }
        }
    }
    if email.is_empty() {
        email = format!("{login}@users.noreply.github.com");
    }

    Ok(GitHubUser {
        login,
        name,
        avatar_url,
        email,
    })
}

// ---------- Repositories & Invitations ----------

fn parse_repo_summary(v: &Value, current_login: Option<&str>) -> Option<GitHubRepoSummary> {
    let owner = v.pointer("/owner/login").and_then(Value::as_str)?.to_string();
    let name = v.get("name").and_then(Value::as_str)?.to_string();
    let full_name = v
        .get("full_name")
        .and_then(Value::as_str)
        .map(String::from)
        .unwrap_or_else(|| format!("{owner}/{name}"));
    let private = v.get("private").and_then(Value::as_bool).unwrap_or(false);
    let default_branch = v
        .get("default_branch")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("main")
        .to_string();
    let description = v
        .get("description")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let updated_at = v
        .get("updated_at")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let html_url = v
        .get("html_url")
        .and_then(Value::as_str)
        .map(String::from)
        .unwrap_or_else(|| format!("https://github.com/{full_name}"));
    let is_collaborator = current_login
        .map(|me| !owner.eq_ignore_ascii_case(me))
        .unwrap_or(false);

    Some(GitHubRepoSummary {
        owner,
        name,
        full_name,
        private,
        default_branch,
        description,
        updated_at,
        html_url,
        is_collaborator,
    })
}

pub async fn list_repos() -> AppResult<Vec<GitHubRepoSummary>> {
    let (token, user) = require_token()?;
    let login = user.as_ref().map(|u| u.login.as_str());
    let client = http_client()?;
    let resp = client
        .get(format!(
            "{GITHUB_API}/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member"
        ))
        .headers(api_headers(Some(&token))?)
        .send()
        .await?;
    let resp = check_github_response(resp, "listing GitHub repositories").await?;
    let list: Vec<Value> = resp.json().await?;
    Ok(list
        .iter()
        .filter_map(|v| parse_repo_summary(v, login))
        .collect())
}

pub async fn get_repo_info(
    token: Option<&str>,
    owner: &str,
    repo: &str,
) -> AppResult<GitHubRepoSummary> {
    let client = http_client()?;
    let url = format!(
        "{GITHUB_API}/repos/{}/{}",
        percent_encode_segment(owner),
        percent_encode_segment(repo)
    );
    let resp = client
        .get(url)
        .headers(api_headers(token)?)
        .send()
        .await?;
    let resp = check_github_response(resp, &format!("loading {owner}/{repo}")).await?;
    let v: Value = resp.json().await?;
    parse_repo_summary(&v, None)
        .ok_or_else(|| AppError::msg("Unexpected repository metadata returned by GitHub."))
}

pub async fn list_invitations() -> AppResult<Vec<GitHubInvitation>> {
    let (token, _) = require_token()?;
    let client = http_client()?;
    let resp = client
        .get(format!("{GITHUB_API}/user/repository_invitations?per_page=100"))
        .headers(api_headers(Some(&token))?)
        .send()
        .await?;
    let resp = check_github_response(resp, "listing repository invitations").await?;
    let list: Vec<Value> = resp.json().await?;

    let mut out = Vec::new();
    for v in list {
        let Some(id) = v.get("id").and_then(Value::as_u64) else {
            continue;
        };
        let repo_owner = v
            .pointer("/repository/owner/login")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let repo_name = v
            .pointer("/repository/name")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let repo_full_name = v
            .pointer("/repository/full_name")
            .and_then(Value::as_str)
            .map(String::from)
            .unwrap_or_else(|| format!("{repo_owner}/{repo_name}"));
        let private = v
            .pointer("/repository/private")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let inviter_login = v
            .pointer("/inviter/login")
            .and_then(Value::as_str)
            .unwrap_or("someone")
            .to_string();
        let inviter_avatar_url = v
            .pointer("/inviter/avatar_url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let created_at = v
            .get("created_at")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let html_url = v
            .get("html_url")
            .and_then(Value::as_str)
            .or_else(|| v.pointer("/repository/html_url").and_then(Value::as_str))
            .unwrap_or("")
            .to_string();

        out.push(GitHubInvitation {
            id,
            repo_owner,
            repo_name,
            repo_full_name,
            private,
            inviter_login,
            inviter_avatar_url,
            created_at,
            html_url,
        });
    }
    Ok(out)
}

pub async fn accept_invitation(invitation_id: u64) -> AppResult<()> {
    let (token, _) = require_token()?;
    let client = http_client()?;
    let resp = client
        .patch(format!(
            "{GITHUB_API}/user/repository_invitations/{invitation_id}"
        ))
        .headers(api_headers(Some(&token))?)
        .send()
        .await?;
    check_github_response(resp, "accepting repository invitation").await?;
    Ok(())
}

pub async fn create_repo(
    name: &str,
    is_private: bool,
    description: &str,
) -> AppResult<GitHubRepoSummary> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::msg("Please enter a repository name."));
    }
    let (token, user) = require_token()?;
    let client = http_client()?;
    let resp = client
        .post(format!("{GITHUB_API}/user/repos"))
        .headers(api_headers(Some(&token))?)
        .json(&json!({
            "name": trimmed,
            "private": is_private,
            "description": description.trim(),
            "auto_init": false
        }))
        .send()
        .await?;

    if resp.status() == StatusCode::UNPROCESSABLE_ENTITY {
        let body = resp.text().await.unwrap_or_default();
        if body.to_ascii_lowercase().contains("already exists") {
            return Err(AppError::msg(format!(
                "A GitHub repository named '{trimmed}' already exists in your account. Choose a different repository name."
            )));
        }
        let parsed: Option<Value> = serde_json::from_str(&body).ok();
        let detail = parsed
            .as_ref()
            .and_then(|v| v.pointer("/errors/0/message").and_then(Value::as_str))
            .or_else(|| parsed.as_ref().and_then(|v| v.get("message").and_then(Value::as_str)))
            .unwrap_or("Invalid repository name.");
        return Err(AppError::msg(format!(
            "Could not create repository '{trimmed}': {detail}"
        )));
    }

    let resp = check_github_response(resp, &format!("creating repository '{trimmed}'")).await?;
    let v: Value = resp.json().await?;
    parse_repo_summary(&v, user.as_ref().map(|u| u.login.as_str()))
        .ok_or_else(|| AppError::msg("Unexpected response after creating GitHub repository."))
}

// ---------- Collaborators ----------

pub async fn list_collaborators(owner: &str, repo: &str) -> AppResult<Vec<GitHubCollaborator>> {
    let (token, _) = require_token()?;
    let client = http_client()?;
    let headers = api_headers(Some(&token))?;
    let enc_owner = percent_encode_segment(owner);
    let enc_repo = percent_encode_segment(repo);

    let collab_resp = client
        .get(format!(
            "{GITHUB_API}/repos/{enc_owner}/{enc_repo}/collaborators?per_page=100"
        ))
        .headers(headers.clone())
        .send()
        .await?;
    let collab_resp = check_github_response(collab_resp, "listing collaborators").await?;
    let collab_json: Vec<Value> = collab_resp.json().await?;

    let mut out = Vec::new();
    for v in collab_json {
        let Some(login) = v.get("login").and_then(Value::as_str) else {
            continue;
        };
        let avatar_url = v
            .get("avatar_url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let role_name = v
            .get("role_name")
            .and_then(Value::as_str)
            .map(String::from)
            .unwrap_or_else(|| {
                if v.pointer("/permissions/admin").and_then(Value::as_bool) == Some(true) {
                    "admin".into()
                } else if v.pointer("/permissions/push").and_then(Value::as_bool) == Some(true) {
                    "write".into()
                } else {
                    "read".into()
                }
            });
        out.push(GitHubCollaborator {
            login: login.to_string(),
            avatar_url,
            role_name,
            pending: false,
            invitation_id: None,
        });
    }

    // Pending invitations require push/admin access; ignore 403 gracefully for read-only users.
    if let Ok(inv_resp) = client
        .get(format!(
            "{GITHUB_API}/repos/{enc_owner}/{enc_repo}/invitations?per_page=100"
        ))
        .headers(headers)
        .send()
        .await
    {
        if inv_resp.status().is_success() {
            if let Ok(inv_json) = inv_resp.json::<Vec<Value>>().await {
                for v in inv_json {
                    let Some(inv_id) = v.get("id").and_then(Value::as_u64) else {
                        continue;
                    };
                    let login = v
                        .pointer("/invitee/login")
                        .and_then(Value::as_str)
                        .unwrap_or("pending-user")
                        .to_string();
                    let avatar_url = v
                        .pointer("/invitee/avatar_url")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let role_name = v
                        .get("permissions")
                        .and_then(Value::as_str)
                        .unwrap_or("write")
                        .to_string();
                    out.push(GitHubCollaborator {
                        login,
                        avatar_url,
                        role_name,
                        pending: true,
                        invitation_id: Some(inv_id),
                    });
                }
            }
        }
    }

    Ok(out)
}

pub async fn invite_collaborator(
    owner: &str,
    repo: &str,
    username_or_url: &str,
) -> AppResult<Vec<GitHubCollaborator>> {
    let username = merge::parse_github_username(username_or_url)?;
    let (token, _) = require_token()?;
    let client = http_client()?;
    let url = format!(
        "{GITHUB_API}/repos/{}/{}/collaborators/{}",
        percent_encode_segment(owner),
        percent_encode_segment(repo),
        percent_encode_segment(&username)
    );
    let resp = client
        .put(url)
        .headers(api_headers(Some(&token))?)
        .json(&json!({ "permission": "push" }))
        .send()
        .await?;
    check_github_response(resp, &format!("inviting @{username}")).await?;
    list_collaborators(owner, repo).await
}

pub async fn remove_collaborator(
    owner: &str,
    repo: &str,
    username: &str,
    invitation_id: Option<u64>,
) -> AppResult<Vec<GitHubCollaborator>> {
    let (token, _) = require_token()?;
    let client = http_client()?;
    let enc_owner = percent_encode_segment(owner);
    let enc_repo = percent_encode_segment(repo);

    if let Some(inv_id) = invitation_id {
        let resp = client
            .delete(format!(
                "{GITHUB_API}/repos/{enc_owner}/{enc_repo}/invitations/{inv_id}"
            ))
            .headers(api_headers(Some(&token))?)
            .send()
            .await?;
        check_github_response(resp, "cancelling pending invitation").await?;
    } else {
        let clean = merge::parse_github_username(username)?;
        let resp = client
            .delete(format!(
                "{GITHUB_API}/repos/{enc_owner}/{enc_repo}/collaborators/{}",
                percent_encode_segment(&clean)
            ))
            .headers(api_headers(Some(&token))?)
            .send()
            .await?;
        check_github_response(resp, &format!("removing collaborator @{clean}")).await?;
    }

    list_collaborators(owner, repo).await
}

// ---------- Local Project File IO ----------

fn is_ignored_rel_path(rel: &str) -> bool {
    let norm = rel.replace('\\', "/");
    let parts: Vec<&str> = norm.split('/').filter(|p| !p.is_empty()).collect();
    if parts.is_empty() {
        return true;
    }
    if matches!(parts[0], "build" | "reviews" | ".prr-snapshots" | ".git") {
        return true;
    }
    for part in &parts {
        if matches!(*part, ".git" | ".prr-snapshots" | ".DS_Store" | "Thumbs.db") {
            return true;
        }
    }
    parts
        .last()
        .is_some_and(|last| last.ends_with(".synctex.gz") || last.ends_with(".prr-tmp"))
}

/// Read all syncable files in a local project folder into a sorted map.
///
/// Skips `build/`, `.prr-snapshots/`, `.git/`, `reviews/`, `.DS_Store`,
/// `*.synctex.gz`, `*.prr-tmp`, symlinks, and files larger than 15 MB.
pub fn read_local_project_files(project_dir: &Path) -> AppResult<BTreeMap<String, Vec<u8>>> {
    if !project_dir.is_dir() {
        return Err(AppError::msg("The project folder is missing."));
    }
    let mut out = BTreeMap::new();
    walk_local_files(project_dir, project_dir, &mut out)?;
    Ok(out)
}

fn walk_local_files(
    root: &Path,
    dir: &Path,
    out: &mut BTreeMap<String, Vec<u8>>,
) -> AppResult<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if matches!(
            name.as_str(),
            ".git" | ".prr-snapshots" | ".DS_Store" | "Thumbs.db"
        ) || name.ends_with(".synctex.gz")
            || name.ends_with(".prr-tmp")
        {
            continue;
        }
        if dir == root && matches!(name.as_str(), "build" | "reviews") {
            continue;
        }
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)?;
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            walk_local_files(root, &path, out)?;
        } else if meta.is_file() {
            if meta.len() > MAX_SYNC_FILE_BYTES {
                continue;
            }
            let rel = rel_path(root, &path);
            if !is_ignored_rel_path(&rel) {
                out.insert(rel, fs::read(&path)?);
            }
        }
    }
    Ok(())
}

pub fn write_file_bytes_atomic(root: &Path, rel: &str, bytes: &[u8]) -> AppResult<()> {
    let abs = safe_join(root, rel)?;
    let parent = abs.parent().unwrap_or(root);
    fs::create_dir_all(parent)?;
    let name = abs
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".into());
    let tmp = parent.join(format!(".{name}.prr-tmp"));
    fs::write(&tmp, bytes)?;
    if let Err(e) = fs::rename(&tmp, &abs) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

fn prune_empty_parents(root: &Path, file_abs: &Path) {
    let mut cur = file_abs.parent();
    while let Some(dir) = cur {
        if dir == root || !dir.starts_with(root) {
            break;
        }
        if fs::remove_dir(dir).is_err() {
            break;
        }
        cur = dir.parent();
    }
}

/// Best-effort title extraction from `\title{...}` in a LaTeX main file.
pub fn extract_tex_title(bytes: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(bytes).ok()?;
    for line in text.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with('%') {
            continue;
        }
        if let Some(cap) = TITLE_RE.captures(trimmed) {
            let cleaned = cap[1]
                .replace("\\\\", " ")
                .replace('\n', " ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            if !cleaned.is_empty() && !cleaned.contains('\\') && cleaned.len() <= 160 {
                return Some(cleaned);
            }
        }
    }
    None
}

// ---------- GitHub Git Data API (Trees, Blobs, Commits) ----------

struct CommitHeadInfo {
    sha: String,
    tree_sha: String,
    author: String,
}

async fn fetch_commit_head(
    client: &Client,
    token: Option<&str>,
    owner: &str,
    repo: &str,
    ref_or_sha: &str,
) -> AppResult<Option<CommitHeadInfo>> {
    let url = format!(
        "{GITHUB_API}/repos/{}/{}/commits/{}",
        percent_encode_segment(owner),
        percent_encode_segment(repo),
        percent_encode_path(ref_or_sha)
    );
    let resp = client.get(url).headers(api_headers(token)?).send().await?;
    if matches!(
        resp.status(),
        StatusCode::CONFLICT | StatusCode::NOT_FOUND | StatusCode::UNPROCESSABLE_ENTITY
    ) {
        let body = resp.text().await.unwrap_or_default();
        let lower = body.to_ascii_lowercase();
        if lower.contains("empty") || lower.contains("no commit found") {
            return Ok(None);
        }
        return Err(AppError::msg(format!(
            "Could not find commit or branch '{ref_or_sha}' in {owner}/{repo}."
        )));
    }
    let resp =
        check_github_response(resp, &format!("fetching commit {ref_or_sha} of {owner}/{repo}"))
            .await?;
    let v: Value = resp.json().await?;
    let sha = v
        .get("sha")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::msg("Missing commit SHA in GitHub response"))?
        .to_string();
    let tree_sha = v
        .pointer("/commit/tree/sha")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::msg("Missing tree SHA in GitHub response"))?
        .to_string();
    let author = v
        .pointer("/author/login")
        .and_then(Value::as_str)
        .or_else(|| v.pointer("/commit/author/name").and_then(Value::as_str))
        .unwrap_or("co-author")
        .to_string();
    Ok(Some(CommitHeadInfo {
        sha,
        tree_sha,
        author,
    }))
}

async fn fetch_tree_index(
    client: &Client,
    token: Option<&str>,
    owner: &str,
    repo: &str,
    tree_sha: &str,
) -> AppResult<BTreeMap<String, (String, u64)>> {
    let url = format!(
        "{GITHUB_API}/repos/{}/{}/git/trees/{}?recursive=1",
        percent_encode_segment(owner),
        percent_encode_segment(repo),
        percent_encode_segment(tree_sha)
    );
    let resp = client.get(url).headers(api_headers(token)?).send().await?;
    let resp = check_github_response(resp, "fetching repository file tree").await?;
    let v: Value = resp.json().await?;

    let mut index = BTreeMap::new();
    if let Some(entries) = v.get("tree").and_then(Value::as_array) {
        for item in entries {
            if item.get("type").and_then(Value::as_str) != Some("blob") {
                continue;
            }
            let Some(path) = item.get("path").and_then(Value::as_str) else {
                continue;
            };
            let Some(sha) = item.get("sha").and_then(Value::as_str) else {
                continue;
            };
            let size = item.get("size").and_then(Value::as_u64).unwrap_or(0);
            if size > MAX_SYNC_FILE_BYTES {
                continue;
            }
            index.insert(path.to_string(), (sha.to_string(), size));
        }
    }
    Ok(index)
}

async fn fetch_blob_bytes(
    client: &Client,
    token: Option<&str>,
    owner: &str,
    repo: &str,
    blob_sha: &str,
) -> AppResult<Vec<u8>> {
    let url = format!(
        "{GITHUB_API}/repos/{}/{}/git/blobs/{}",
        percent_encode_segment(owner),
        percent_encode_segment(repo),
        percent_encode_segment(blob_sha)
    );
    let resp = client.get(url).headers(api_headers(token)?).send().await?;
    let resp = check_github_response(resp, "downloading file from GitHub").await?;
    let v: Value = resp.json().await?;
    let encoding = v
        .get("encoding")
        .and_then(Value::as_str)
        .unwrap_or("base64");
    let content = v.get("content").and_then(Value::as_str).unwrap_or("");
    if encoding == "base64" {
        base64_decode(content)
    } else {
        Ok(content.as_bytes().to_vec())
    }
}

/// Resolve `ref_or_sha` and download all syncable files under optional `subpath`.
/// Returns `(commit_sha, files)`.
pub async fn fetch_tree_files(
    token: Option<&str>,
    owner: &str,
    repo: &str,
    ref_or_sha: &str,
    subpath: Option<&str>,
) -> AppResult<(String, BTreeMap<String, Vec<u8>>)> {
    let client = http_client()?;
    let head = fetch_commit_head(&client, token, owner, repo, ref_or_sha)
        .await?
        .ok_or_else(|| {
            AppError::msg(format!(
                "Repository {owner}/{repo} has no commits on '{ref_or_sha}' yet."
            ))
        })?;
    let files = download_tree_blobs(&client, token, owner, repo, &head.tree_sha, subpath).await?;
    Ok((head.sha, files))
}

async fn download_tree_blobs(
    client: &Client,
    token: Option<&str>,
    owner: &str,
    repo: &str,
    tree_sha: &str,
    subpath: Option<&str>,
) -> AppResult<BTreeMap<String, Vec<u8>>> {
    let index = fetch_tree_index(client, token, owner, repo, tree_sha).await?;
    let clean_sub = subpath
        .map(|s| s.trim().replace('\\', "/").trim_matches('/').to_string())
        .filter(|s| !s.is_empty());

    let mut targets: Vec<(String, String)> = Vec::new();
    for (full_path, (blob_sha, _)) in index {
        let rel = if let Some(prefix) = clean_sub.as_deref() {
            let Some(rest) = full_path.strip_prefix(&format!("{prefix}/")) else {
                continue;
            };
            rest.to_string()
        } else {
            full_path
        };
        if is_ignored_rel_path(&rel) {
            continue;
        }
        targets.push((rel, blob_sha));
    }

    let mut files = BTreeMap::new();
    let tok_owned = token.map(String::from);

    for chunk in targets.chunks(BLOB_FETCH_BATCH) {
        let mut handles = Vec::with_capacity(chunk.len());
        for (rel, blob_sha) in chunk {
            let c = client.clone();
            let t = tok_owned.clone();
            let o = owner.to_string();
            let r = repo.to_string();
            let rel_owned = rel.clone();
            let sha_owned = blob_sha.clone();
            handles.push(tauri::async_runtime::spawn(async move {
                let bytes = fetch_blob_bytes(&c, t.as_deref(), &o, &r, &sha_owned).await?;
                Ok::<(String, Vec<u8>), AppError>((rel_owned, bytes))
            }));
        }
        for handle in handles {
            let (rel, bytes) = handle
                .await
                .map_err(|e| AppError::msg(format!("Download task failed: {e}")))??;
            files.insert(rel, bytes);
        }
    }

    Ok(files)
}

fn format_commit_message(message: &str, co_authors: &[String]) -> String {
    let base = message.trim();
    let base = if base.is_empty() {
        "Update manuscript from PreReviseResearch"
    } else {
        base
    };
    let trailers: Vec<String> = co_authors
        .iter()
        .map(|c| c.trim())
        .filter(|c| !c.is_empty())
        .map(|c| {
            if c.to_ascii_lowercase().starts_with("co-authored-by:") {
                c.to_string()
            } else if c.contains('<') && c.contains('>') {
                format!("Co-authored-by: {c}")
            } else {
                let handle = c.trim_start_matches('@');
                format!("Co-authored-by: {handle} <{handle}@users.noreply.github.com>")
            }
        })
        .collect();
    if trailers.is_empty() {
        base.to_string()
    } else {
        format!("{base}\n\n{}", trailers.join("\n"))
    }
}

async fn create_blob(
    client: &Client,
    token: &str,
    owner: &str,
    repo: &str,
    bytes: &[u8],
) -> AppResult<String> {
    let url = format!(
        "{GITHUB_API}/repos/{}/{}/git/blobs",
        percent_encode_segment(owner),
        percent_encode_segment(repo)
    );
    let resp = client
        .post(url)
        .headers(api_headers(Some(token))?)
        .json(&json!({
            "content": base64_encode(bytes),
            "encoding": "base64"
        }))
        .send()
        .await?;
    let resp = check_github_response(resp, "uploading file to GitHub").await?;
    let v: Value = resp.json().await?;
    v.get("sha")
        .and_then(Value::as_str)
        .map(String::from)
        .ok_or_else(|| AppError::msg("Missing blob SHA in GitHub response"))
}

/// Push a full snapshot of `files` as a single GitHub commit on `branch`.
///
/// Reuses unchanged blob SHAs when `parent_sha` and `parent_files` are known,
/// handles brand-new empty repositories cleanly without requiring local `git`,
/// and appends `Co-authored-by:` trailers when `co_authors` is non-empty.
#[allow(clippy::too_many_arguments)]
pub async fn push_files_commit(
    token: &str,
    owner: &str,
    repo: &str,
    branch: &str,
    parent_sha: Option<&str>,
    parent_files: Option<&BTreeMap<String, Vec<u8>>>,
    files: &BTreeMap<String, Vec<u8>>,
    message: &str,
    co_authors: &[String],
) -> AppResult<String> {
    if files.is_empty() {
        return Err(AppError::msg("There are no project files to upload."));
    }

    let client = http_client()?;
    let headers = api_headers(Some(token))?;
    let full_message = format_commit_message(message, co_authors);
    let enc_owner = percent_encode_segment(owner);
    let enc_repo = percent_encode_segment(repo);

    // Handle brand-new empty repository: Git Data API rejects empty repos with 409,
    // so seed one file via the Contents API first to initialize Git object storage.
    let mut seed_sha: Option<String> = None;
    let mut reusable_blobs: HashMap<String, String> = HashMap::new();

    if let Some(psha) = parent_sha {
        if let Some(head) = fetch_commit_head(&client, Some(token), owner, repo, psha).await? {
            let idx = fetch_tree_index(&client, Some(token), owner, repo, &head.tree_sha).await?;
            if let Some(pfiles) = parent_files {
                for (path, (blob_sha, _)) in idx {
                    if pfiles
                        .get(&path)
                        .is_some_and(|old_b| files.get(&path) == Some(old_b))
                    {
                        reusable_blobs.insert(path, blob_sha);
                    }
                }
            }
        }
    } else {
        let (first_path, first_bytes) = files.iter().next().expect("checked non-empty");
        let put_url = format!(
            "{GITHUB_API}/repos/{enc_owner}/{enc_repo}/contents/{}",
            percent_encode_path(first_path)
        );
        let resp = client
            .put(put_url)
            .headers(headers.clone())
            .json(&json!({
                "message": full_message,
                "content": base64_encode(first_bytes),
                "branch": branch
            }))
            .send()
            .await?;
        let resp = check_github_response(resp, "initializing repository").await?;
        let v: Value = resp.json().await?;
        let commit_sha = v
            .pointer("/commit/sha")
            .and_then(Value::as_str)
            .ok_or_else(|| AppError::msg("Missing commit SHA after initializing repository"))?
            .to_string();
        if files.len() == 1 {
            return Ok(commit_sha);
        }
        if let Some(blob_sha) = v.pointer("/content/sha").and_then(Value::as_str) {
            reusable_blobs.insert(first_path.clone(), blob_sha.to_string());
        }
        seed_sha = Some(commit_sha);
    }

    // Upload blobs for new or modified files only.
    let mut tree_entries: Vec<Value> = Vec::with_capacity(files.len());
    for (path, bytes) in files {
        let blob_sha = if let Some(existing) = reusable_blobs.get(path) {
            existing.clone()
        } else {
            create_blob(&client, token, owner, repo, bytes).await?
        };
        tree_entries.push(json!({
            "path": path,
            "mode": "100644",
            "type": "blob",
            "sha": blob_sha
        }));
    }

    // Create full tree (omitting base_tree ensures deleted files are removed cleanly).
    let tree_resp = client
        .post(format!("{GITHUB_API}/repos/{enc_owner}/{enc_repo}/git/trees"))
        .headers(headers.clone())
        .json(&json!({ "tree": tree_entries }))
        .send()
        .await?;
    let tree_resp = check_github_response(tree_resp, "creating GitHub file tree").await?;
    let tree_json: Value = tree_resp.json().await?;
    let new_tree_sha = tree_json
        .get("sha")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::msg("Missing tree SHA in GitHub response"))?
        .to_string();

    // Create commit. For a freshly seeded repo, prefer a clean single root commit
    // (parents = []) and fall back to parents = [seed_sha] if force-update is blocked.
    let parents: Vec<&str> = if let Some(psha) = parent_sha {
        vec![psha]
    } else {
        vec![]
    };
    let commit_resp = client
        .post(format!("{GITHUB_API}/repos/{enc_owner}/{enc_repo}/git/commits"))
        .headers(headers.clone())
        .json(&json!({
            "message": full_message,
            "tree": new_tree_sha,
            "parents": parents
        }))
        .send()
        .await?;
    let commit_resp = check_github_response(commit_resp, "creating GitHub commit").await?;
    let commit_json: Value = commit_resp.json().await?;
    let new_commit_sha = commit_json
        .get("sha")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::msg("Missing commit SHA in GitHub response"))?
        .to_string();

    // Update branch ref.
    let ref_url = format!(
        "{GITHUB_API}/repos/{enc_owner}/{enc_repo}/git/refs/heads/{}",
        percent_encode_path(branch)
    );
    let force_initial = parent_sha.is_none();
    let patch_resp = client
        .patch(&ref_url)
        .headers(headers.clone())
        .json(&json!({
            "sha": new_commit_sha,
            "force": force_initial
        }))
        .send()
        .await?;

    if patch_resp.status().is_success() {
        return Ok(new_commit_sha);
    }

    // Fallback for initial publish if force-pushing over seed commit is disallowed.
    if let Some(s_sha) = seed_sha {
        let fallback_commit = client
            .post(format!("{GITHUB_API}/repos/{enc_owner}/{enc_repo}/git/commits"))
            .headers(headers.clone())
            .json(&json!({
                "message": full_message,
                "tree": new_tree_sha,
                "parents": [s_sha]
            }))
            .send()
            .await?;
        let fallback_commit =
            check_github_response(fallback_commit, "creating follow-up initial commit").await?;
        let fj: Value = fallback_commit.json().await?;
        let f_sha = fj
            .get("sha")
            .and_then(Value::as_str)
            .ok_or_else(|| AppError::msg("Missing commit SHA in GitHub response"))?
            .to_string();
        let f_patch = client
            .patch(&ref_url)
            .headers(headers)
            .json(&json!({ "sha": f_sha, "force": false }))
            .send()
            .await?;
        check_github_response(f_patch, "updating branch reference").await?;
        return Ok(f_sha);
    }

    if patch_resp.status() == StatusCode::UNPROCESSABLE_ENTITY {
        return Err(AppError::msg(
            "Your co-author pushed a newer commit while you were syncing. Please click Sync again to merge safely.",
        ));
    }
    check_github_response(patch_resp, &format!("updating branch '{branch}'")).await?;
    Ok(new_commit_sha)
}

// ---------- Safe 3-Way Project Sync ----------

#[allow(clippy::too_many_arguments)]
pub async fn sync_project_files(
    project_dir: &Path,
    owner: &str,
    repo: &str,
    branch: &str,
    last_sha: Option<&str>,
    commit_message: &str,
    co_authors: &[String],
    resolutions: &[ConflictResolution],
) -> AppResult<GitHubSyncResult> {
    let (token, _) = require_token()?;

    // Safety net: always snapshot current local files before touching disk or remote.
    let _ = snapshots::snapshot(project_dir, "Auto-backup before GitHub sync")?;

    let local_files = read_local_project_files(project_dir)?;
    let client = http_client()?;
    let remote_head = fetch_commit_head(&client, Some(&token), owner, repo, branch).await?;

    // Empty remote repository / unborn branch: push local project directly.
    let Some(remote_head) = remote_head else {
        let msg = if commit_message.trim().is_empty() {
            "Initial upload from PreReviseResearch"
        } else {
            commit_message
        };
        let new_sha = push_files_commit(
            &token,
            owner,
            repo,
            branch,
            None,
            None,
            &local_files,
            msg,
            co_authors,
        )
        .await?;
        let pushed: Vec<String> = local_files.keys().cloned().collect();
        return Ok(GitHubSyncResult {
            status: "pushed".into(),
            new_sha: Some(new_sha),
            summary: format!("Uploaded {} file(s) to GitHub.", pushed.len()),
            files_updated: Vec::new(),
            files_pushed: pushed,
            conflicts: Vec::new(),
        });
    };

    let remote_files =
        download_tree_blobs(&client, Some(&token), owner, repo, &remote_head.tree_sha, None)
            .await?;

    if local_files == remote_files {
        return Ok(GitHubSyncResult {
            status: "up_to_date".into(),
            new_sha: Some(remote_head.sha),
            summary: "Everything is already up to date with GitHub.".into(),
            files_updated: Vec::new(),
            files_pushed: Vec::new(),
            conflicts: Vec::new(),
        });
    }

    // Fast path: remote hasn't moved since our last sync, so all diffs are local edits.
    let last_trimmed = last_sha.map(str::trim).filter(|s| !s.is_empty());
    if last_trimmed == Some(remote_head.sha.as_str()) {
        let mut files_pushed = Vec::new();
        let all_paths: BTreeSet<&String> = local_files.keys().chain(remote_files.keys()).collect();
        for p in all_paths {
            if local_files.get(p) != remote_files.get(p) {
                files_pushed.push(p.clone());
            }
        }
        let new_sha = push_files_commit(
            &token,
            owner,
            repo,
            branch,
            Some(&remote_head.sha),
            Some(&remote_files),
            &local_files,
            commit_message,
            co_authors,
        )
        .await?;
        return Ok(GitHubSyncResult {
            status: "pushed".into(),
            new_sha: Some(new_sha),
            summary: format!("Pushed {} changed file(s) to GitHub.", files_pushed.len()),
            files_updated: Vec::new(),
            files_pushed,
            conflicts: Vec::new(),
        });
    }

    // Remote moved (or first sync after link): fetch common base tree if available.
    let base_files: BTreeMap<String, Vec<u8>> = if let Some(bsha) = last_trimmed {
        match fetch_commit_head(&client, Some(&token), owner, repo, bsha).await {
            Ok(Some(bh)) => download_tree_blobs(
                &client,
                Some(&token),
                owner,
                repo,
                &bh.tree_sha,
                None,
            )
            .await
            .unwrap_or_default(),
            _ => BTreeMap::new(),
        }
    } else {
        BTreeMap::new()
    };

    let resolution_map: HashMap<&str, &str> = resolutions
        .iter()
        .map(|r| (r.path.as_str(), r.choice.as_str()))
        .collect();

    let mut all_paths: BTreeSet<String> = BTreeSet::new();
    all_paths.extend(base_files.keys().cloned());
    all_paths.extend(local_files.keys().cloned());
    all_paths.extend(remote_files.keys().cloned());

    let mut merged_files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut files_updated: Vec<String> = Vec::new();
    let mut files_pushed: Vec<String> = Vec::new();
    let mut conflicts: Vec<SyncConflict> = Vec::new();

    for path in all_paths {
        let b = base_files.get(&path);
        let l = local_files.get(&path);
        let r = remote_files.get(&path);

        if l == r {
            if let Some(bytes) = l {
                merged_files.insert(path, bytes.clone());
            }
            continue;
        }

        if l == b {
            // Only remote changed.
            if let Some(bytes) = r {
                merged_files.insert(path.clone(), bytes.clone());
            }
            files_updated.push(path);
            continue;
        }

        if r == b {
            // Only local changed.
            if let Some(bytes) = l {
                merged_files.insert(path.clone(), bytes.clone());
            }
            files_pushed.push(path);
            continue;
        }

        // Both sides changed differently — check explicit user resolution first.
        if let Some(&choice) = resolution_map.get(path.as_str()) {
            match choice {
                "mine" => {
                    if let Some(bytes) = l {
                        merged_files.insert(path.clone(), bytes.clone());
                    }
                    if l != r {
                        files_pushed.push(path);
                    }
                }
                "theirs" => {
                    if let Some(bytes) = r {
                        merged_files.insert(path.clone(), bytes.clone());
                    }
                    if r != l {
                        files_updated.push(path);
                    }
                }
                "both" => {
                    let combined = combine_both_versions(l, r);
                    if let Some(bytes) = combined {
                        if Some(&bytes) != l {
                            files_updated.push(path.clone());
                        }
                        if Some(&bytes) != r {
                            files_pushed.push(path.clone());
                        }
                        merged_files.insert(path, bytes);
                    }
                }
                _ => {
                    conflicts.push(build_sync_conflict(&path, b, l, r, &remote_head.author));
                }
            }
            continue;
        }

        // Attempt clean 3-way text merge when both local and remote are UTF-8 text files.
        let can_text_merge = matches!((l, r), (Some(lb), Some(rb)) if !is_binary(lb) && !is_binary(rb))
            && b.is_none_or(|bb| !is_binary(bb));

        if can_text_merge {
            let base_str = b
                .and_then(|bb| std::str::from_utf8(bb).ok())
                .unwrap_or("");
            let local_str = std::str::from_utf8(l.unwrap()).unwrap_or("");
            let remote_str = std::str::from_utf8(r.unwrap()).unwrap_or("");
            match merge3(base_str, local_str, remote_str) {
                Merge3Outcome::Clean(merged_str) => {
                    let bytes = merged_str.into_bytes();
                    if Some(&bytes) != l {
                        files_updated.push(path.clone());
                    }
                    if Some(&bytes) != r {
                        files_pushed.push(path.clone());
                    }
                    merged_files.insert(path, bytes);
                }
                Merge3Outcome::Conflict => {
                    conflicts.push(build_sync_conflict(&path, b, l, r, &remote_head.author));
                }
            }
        } else {
            conflicts.push(build_sync_conflict(&path, b, l, r, &remote_head.author));
        }
    }

    // Never touch disk if any conflict remains unresolved.
    if !conflicts.is_empty() {
        return Ok(GitHubSyncResult {
            status: "conflict".into(),
            new_sha: None,
            summary: format!(
                "{} file(s) were edited by both you and {} — choose which version to keep.",
                conflicts.len(),
                remote_head.author
            ),
            files_updated: Vec::new(),
            files_pushed: Vec::new(),
            conflicts,
        });
    }

    // Apply disk updates safely.
    let mut disk_changed = false;
    for (path, bytes) in &merged_files {
        if local_files.get(path) != Some(bytes) {
            write_file_bytes_atomic(project_dir, path, bytes)?;
            disk_changed = true;
        }
    }
    for old_path in local_files.keys() {
        if !merged_files.contains_key(old_path) {
            let abs = safe_join(project_dir, old_path)?;
            if abs.is_file() {
                fs::remove_file(&abs)?;
                prune_empty_parents(project_dir, &abs);
                disk_changed = true;
            }
        }
    }

    if disk_changed {
        let _ = snapshots::snapshot(project_dir, "Synced from GitHub")?;
    }

    // Push merged tree if it differs from remote HEAD.
    let (final_sha, pushed_now) = if merged_files != remote_files {
        let default_msg = if !files_updated.is_empty() {
            "Merge changes with GitHub"
        } else {
            "Update manuscript from PreReviseResearch"
        };
        let msg = if commit_message.trim().is_empty() {
            default_msg
        } else {
            commit_message
        };
        let sha = push_files_commit(
            &token,
            owner,
            repo,
            branch,
            Some(&remote_head.sha),
            Some(&remote_files),
            &merged_files,
            msg,
            co_authors,
        )
        .await?;
        (sha, true)
    } else {
        (remote_head.sha, false)
    };

    let (status, summary) = match (!files_updated.is_empty(), pushed_now) {
        (true, true) => (
            "merged",
            format!(
                "Merged cleanly: updated {} local file(s) and pushed {} file(s).",
                files_updated.len(),
                files_pushed.len()
            ),
        ),
        (false, true) => (
            "pushed",
            format!("Pushed {} changed file(s) to GitHub.", files_pushed.len()),
        ),
        (true, false) => (
            "pulled",
            format!(
                "Updated {} file(s) from GitHub ({}).",
                files_updated.len(),
                remote_head.author
            ),
        ),
        (false, false) => (
            "up_to_date",
            "Everything is already up to date with GitHub.".to_string(),
        ),
    };

    Ok(GitHubSyncResult {
        status: status.into(),
        new_sha: Some(final_sha),
        summary,
        files_updated,
        files_pushed,
        conflicts: Vec::new(),
    })
}

fn combine_both_versions(
    local: Option<&Vec<u8>>,
    remote: Option<&Vec<u8>>,
) -> Option<Vec<u8>> {
    match (local, remote) {
        (Some(lb), Some(rb)) => {
            if is_binary(lb) || is_binary(rb) {
                Some(lb.clone())
            } else {
                let l_str = String::from_utf8_lossy(lb);
                let r_str = String::from_utf8_lossy(rb);
                Some(
                    format!("{l_str}\n\n% --- Co-author version ---\n{r_str}")
                        .into_bytes(),
                )
            }
        }
        (Some(lb), None) => Some(lb.clone()),
        (None, Some(rb)) => Some(rb.clone()),
        (None, None) => None,
    }
}

fn display_conflict_side(bytes: Option<&Vec<u8>>) -> String {
    match bytes {
        None => String::new(),
        Some(b) if is_binary(b) => format!("[Binary file — {} bytes]", b.len()),
        Some(b) => String::from_utf8_lossy(b).into_owned(),
    }
}

fn build_sync_conflict(
    path: &str,
    base: Option<&Vec<u8>>,
    local: Option<&Vec<u8>>,
    remote: Option<&Vec<u8>>,
    remote_author: &str,
) -> SyncConflict {
    SyncConflict {
        path: path.to_string(),
        base_content: display_conflict_side(base),
        local_content: display_conflict_side(local),
        remote_content: display_conflict_side(remote),
        remote_author: remote_author.to_string(),
    }
}

// ---------- History, Diffs, Revision Diff PDF, Restore ----------

pub async fn list_commits(
    owner: &str,
    repo: &str,
    branch: &str,
) -> AppResult<Vec<GitHubCommitEntry>> {
    let token = optional_token();
    let client = http_client()?;
    let url = format!(
        "{GITHUB_API}/repos/{}/{}/commits?sha={}&per_page=50",
        percent_encode_segment(owner),
        percent_encode_segment(repo),
        percent_encode_segment(branch)
    );
    let resp = client
        .get(url)
        .headers(api_headers(token.as_deref())?)
        .send()
        .await?;
    if resp.status() == StatusCode::CONFLICT {
        return Ok(Vec::new());
    }
    let resp = check_github_response(resp, "listing GitHub commits").await?;
    let list: Vec<Value> = resp.json().await?;

    let mut out = Vec::new();
    for v in list {
        let Some(sha) = v.get("sha").and_then(Value::as_str) else {
            continue;
        };
        let short_sha = sha[..sha.len().min(7)].to_string();
        let message = v
            .pointer("/commit/message")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim_end()
            .to_string();
        let author_name = v
            .pointer("/commit/author/name")
            .and_then(Value::as_str)
            .or_else(|| v.pointer("/author/login").and_then(Value::as_str))
            .unwrap_or("Unknown")
            .to_string();
        let author_login = v
            .pointer("/author/login")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let author_avatar_url = v
            .pointer("/author/avatar_url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let at = v
            .pointer("/commit/author/date")
            .and_then(Value::as_str)
            .or_else(|| v.pointer("/commit/committer/date").and_then(Value::as_str))
            .unwrap_or("")
            .to_string();
        let html_url = v
            .get("html_url")
            .and_then(Value::as_str)
            .map(String::from)
            .unwrap_or_else(|| format!("https://github.com/{owner}/{repo}/commit/{sha}"));

        out.push(GitHubCommitEntry {
            sha: sha.to_string(),
            short_sha,
            message,
            author_name,
            author_login,
            author_avatar_url,
            at,
            html_url,
        });
    }
    Ok(out)
}

pub async fn diff_commits(
    project_dir: &Path,
    owner: &str,
    repo: &str,
    from_sha: &str,
    to_sha: Option<&str>,
) -> AppResult<Vec<FileDiff>> {
    let token = optional_token();
    let (_, old_files) =
        fetch_tree_files(token.as_deref(), owner, repo, from_sha.trim(), None).await?;
    let to_clean = to_sha.map(str::trim).filter(|s| !s.is_empty());
    let new_files = match to_clean {
        Some(sha) => {
            fetch_tree_files(token.as_deref(), owner, repo, sha, None)
                .await?
                .1
        }
        None => read_local_project_files(project_dir)?,
    };
    Ok(diff_file_maps(&old_files, &new_files))
}

pub async fn generate_revision_diff_pdf(
    project_dir: &Path,
    main_file: &str,
    owner: &str,
    repo: &str,
    from_sha: &str,
    to_sha: Option<&str>,
) -> AppResult<RevisionDiffResult> {
    let token = optional_token();
    let (resolved_from, old_files) =
        fetch_tree_files(token.as_deref(), owner, repo, from_sha.trim(), None).await?;
    let from7 = &resolved_from[..resolved_from.len().min(7)];

    let to_clean = to_sha.map(str::trim).filter(|s| !s.is_empty());
    let (new_files, to_label) = match to_clean {
        Some(sha) => {
            let (resolved_to, files) =
                fetch_tree_files(token.as_deref(), owner, repo, sha, None).await?;
            let label = resolved_to[..resolved_to.len().min(7)].to_string();
            (files, label)
        }
        None => (read_local_project_files(project_dir)?, "working".to_string()),
    };

    let mut visited_old = HashSet::new();
    let old_tex = inline_includes_from_map(&old_files, main_file, 0, &mut visited_old)
        .ok_or_else(|| {
            AppError::msg(format!(
                "Main file {main_file} not found in GitHub commit {from7}"
            ))
        })?;

    let mut visited_new = HashSet::new();
    let new_tex = inline_includes_from_map(&new_files, main_file, 0, &mut visited_new)
        .ok_or_else(|| {
            AppError::msg(format!(
                "Main file {main_file} not found in target version ({to_label})"
            ))
        })?;

    let (diff_tex, additions, deletions) = generate_latex_diff(&old_tex, &new_tex);
    let rel_tex = format!("reviews/diff-gh-{from7}-{to_label}/diff.tex");
    let abs_tex = safe_join(project_dir, &rel_tex)?;
    crate::tracker::letter::write_atomic(&abs_tex, &diff_tex)?;

    let dir_owned = project_dir.to_path_buf();
    let rel_owned = rel_tex.clone();
    let compiled = tauri::async_runtime::spawn_blocking(move || {
        crate::projects::compile::compile(&dir_owned, &rel_owned, false, |_| {})
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))??;

    Ok(RevisionDiffResult {
        tex_path: rel_tex,
        pdf_path: compiled.pdf_path,
        additions,
        deletions,
        success: compiled.success,
        problems: compiled.problems,
        output: compiled.output,
        duration_ms: compiled.duration_ms,
    })
}

fn normalize_rel_tex(raw: &str) -> Option<String> {
    let trimmed = raw.trim().replace('\\', "/");
    let stripped = trimmed.strip_prefix("./").unwrap_or(&trimmed);
    if stripped.is_empty() || stripped.starts_with('/') || stripped.contains(':') {
        return None;
    }
    for part in stripped.split('/') {
        if part == ".." || part.is_empty() {
            return None;
        }
    }
    Some(stripped.to_string())
}

fn find_unescaped_percent(s: &str) -> Option<usize> {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let mut bs: usize = 0;
            let mut j = i;
            while j > 0 && bytes[j - 1] == b'\\' {
                bs += 1;
                j -= 1;
            }
            if bs.is_multiple_of(2) {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

fn read_tex_from_map(files: &BTreeMap<String, Vec<u8>>, rel: &str) -> Option<String> {
    let cleaned = normalize_rel_tex(rel)?;
    let candidates = if cleaned.ends_with(".tex") {
        vec![cleaned]
    } else {
        vec![cleaned.clone(), format!("{cleaned}.tex")]
    };
    for cand in candidates {
        if let Some(bytes) = files.get(&cand) {
            return Some(String::from_utf8_lossy(bytes).into_owned());
        }
    }
    None
}

fn inline_includes_from_map(
    files: &BTreeMap<String, Vec<u8>>,
    rel: &str,
    depth: usize,
    visited: &mut HashSet<String>,
) -> Option<String> {
    if depth > MAX_INCLUDE_DEPTH {
        return None;
    }
    let key = normalize_rel_tex(rel)?;
    if !visited.insert(key.clone()) {
        return None;
    }
    let content = match read_tex_from_map(files, &key) {
        Some(c) => c,
        None => {
            visited.remove(&key);
            return None;
        }
    };

    let mut out = String::with_capacity(content.len());
    for line in content.split_inclusive('\n') {
        let comment_pos = find_unescaped_percent(line);
        let (code_part, rest_part) = match comment_pos {
            Some(pos) => (&line[..pos], &line[pos..]),
            None => (line, ""),
        };

        if !code_part.contains("\\input") && !code_part.contains("\\include") {
            out.push_str(line);
            continue;
        }

        let mut last = 0;
        let mut replaced = false;
        for cap in INCLUDE_RE.captures_iter(code_part) {
            let m = cap.get(0).unwrap();
            let target = cap[2].trim();
            if let Some(child_text) = inline_includes_from_map(files, target, depth + 1, visited) {
                out.push_str(&code_part[last..m.start()]);
                out.push_str(&child_text);
                if !child_text.ends_with('\n') {
                    out.push('\n');
                }
                last = m.end();
                replaced = true;
            }
        }
        if replaced {
            out.push_str(&code_part[last..]);
            out.push_str(rest_part);
        } else {
            out.push_str(line);
        }
    }

    visited.remove(&key);
    Some(out)
}

pub async fn restore_commit(
    project_dir: &Path,
    owner: &str,
    repo: &str,
    sha: &str,
) -> AppResult<Snapshot> {
    let token = optional_token();
    let (resolved_sha, target_files) =
        fetch_tree_files(token.as_deref(), owner, repo, sha.trim(), None).await?;
    let short7 = &resolved_sha[..resolved_sha.len().min(7)];

    // Safety net: backup current state before overwriting.
    let _ = snapshots::snapshot(
        project_dir,
        &format!("Before restoring GitHub commit {short7}"),
    )?;

    let current_files = read_local_project_files(project_dir)?;

    for (path, bytes) in &target_files {
        write_file_bytes_atomic(project_dir, path, bytes)?;
    }

    for old_path in current_files.keys() {
        if !target_files.contains_key(old_path) {
            let abs = safe_join(project_dir, old_path)?;
            if abs.is_file() {
                fs::remove_file(&abs)?;
                prune_empty_parents(project_dir, &abs);
            }
        }
    }

    snapshots::snapshot(project_dir, &format!("Restored GitHub commit {short7}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auth_path_isolates_dev_and_test_from_prod() {
        let cfg = Some(PathBuf::from("/cfg"));
        let tmp = PathBuf::from("/tmp");

        let prod = resolve_auth_path(cfg.clone(), tmp.clone(), None, false, false);
        let dev = resolve_auth_path(cfg.clone(), tmp.clone(), None, true, false);
        let test = resolve_auth_path(cfg.clone(), tmp.clone(), None, true, true);
        let custom = resolve_auth_path(cfg, tmp, Some(PathBuf::from("/custom")), true, true);

        assert_eq!(prod, PathBuf::from("/cfg/PreReviseResearch/github_auth.json"));
        assert_eq!(dev, PathBuf::from("/cfg/PreReviseResearch-Dev/github_auth.json"));
        assert_eq!(test, PathBuf::from("/tmp/PreReviseResearch-Test/github_auth.json"));
        assert_eq!(custom, PathBuf::from("/custom/github_auth.json"));
    }

    #[test]
    fn read_local_project_files_skips_ignored_dirs_and_artifacts() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("sections")).unwrap();
        fs::create_dir_all(root.join("build")).unwrap();
        fs::create_dir_all(root.join("reviews/round-1")).unwrap();
        fs::create_dir_all(root.join(".prr-snapshots")).unwrap();
        fs::create_dir_all(root.join(".git")).unwrap();

        fs::write(root.join("main.tex"), "hello").unwrap();
        fs::write(root.join("sections/intro.tex"), "intro").unwrap();
        fs::write(root.join("build/main.pdf"), "pdf").unwrap();
        fs::write(root.join("reviews/round-1/diff.tex"), "diff").unwrap();
        fs::write(root.join(".prr-snapshots/HEAD"), "ref").unwrap();
        fs::write(root.join(".git/config"), "cfg").unwrap();
        fs::write(root.join(".DS_Store"), "ds").unwrap();
        fs::write(root.join("main.synctex.gz"), "gz").unwrap();
        fs::write(root.join("foo.prr-tmp"), "tmp").unwrap();

        let files = read_local_project_files(root).unwrap();
        let keys: Vec<_> = files.keys().cloned().collect();
        assert_eq!(keys, vec!["main.tex", "sections/intro.tex"]);
    }

    #[test]
    fn commit_message_formats_co_authors_cleanly() {
        let msg = format_commit_message(
            "Revise introduction",
            &[
                "alice".into(),
                "@bob".into(),
                "Prof. Ada <ada@uni.edu>".into(),
            ],
        );
        assert_eq!(
            msg,
            "Revise introduction\n\n\
             Co-authored-by: alice <alice@users.noreply.github.com>\n\
             Co-authored-by: bob <bob@users.noreply.github.com>\n\
             Co-authored-by: Prof. Ada <ada@uni.edu>"
        );
    }

    #[test]
    fn extract_tex_title_reads_simple_title() {
        let tex = b"\\documentclass{article}\n\\title{A Study on Neural Proofs}\n\\begin{document}";
        assert_eq!(
            extract_tex_title(tex).as_deref(),
            Some("A Study on Neural Proofs")
        );
    }
}
