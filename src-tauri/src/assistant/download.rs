//! Verified, resumable downloads (with native parallel Range chunking) and runtime extraction.
use super::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeSet, VecDeque};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Component;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Minimum interval between two `on_progress` calls (~10×/s).
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);
/// Minimum file size to engage parallel HTTP Range downloading (16 MiB).
const PARALLEL_MIN_BYTES: u64 = 16 * 1024 * 1024;
/// Size of each parallel Range chunk (8 MiB — keeps RAM tiny even on 4 GB machines).
const PARALLEL_CHUNK_BYTES: u64 = 8 * 1024 * 1024;
/// Number of concurrent Range connections (similar to `hf_transfer`, saturates high-BDP links).
const PARALLEL_WORKERS: usize = 6;

fn is_loopback_http(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("http://127.0.0.1:") || lower.starts_with("http://localhost:")
}

/// Only https. Unit tests (cfg(test)) may also use a plain-http loopback stub server.
fn url_allowed(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    if lower.starts_with("https://") {
        return true;
    }
    cfg!(test) && is_loopback_http(url)
}

fn part_path(dest: &Path) -> PathBuf {
    let mut name = dest.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".part");
    dest.with_file_name(name)
}

fn chunks_state_path(part: &Path) -> PathBuf {
    let mut name = part.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".chunks");
    part.with_file_name(name)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ChunkState {
    expected_size: u64,
    chunk_size: u64,
    completed: Vec<usize>,
}

fn load_chunk_state(path: &Path, expected_size: u64, chunk_size: u64) -> Option<BTreeSet<usize>> {
    let raw = std::fs::read_to_string(path).ok()?;
    let st: ChunkState = serde_json::from_str(&raw).ok()?;
    if st.expected_size != expected_size || st.chunk_size != chunk_size {
        return None;
    }
    Some(st.completed.into_iter().collect())
}

fn save_chunk_state(path: &Path, expected_size: u64, chunk_size: u64, completed: &BTreeSet<usize>) {
    let st = ChunkState {
        expected_size,
        chunk_size,
        completed: completed.iter().copied().collect(),
    };
    if let Ok(json) = serde_json::to_string(&st) {
        let tmp = path.with_file_name(format!(
            ".{}.{}.tmp",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("chunks"),
            std::process::id()
        ));
        if std::fs::write(&tmp, json).is_ok() {
            let _ = std::fs::rename(&tmp, path);
        }
    }
}

fn file_label(dest: &Path) -> String {
    dest.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "the file".into())
}

fn client(url: &str) -> AppResult<reqwest::Client> {
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 10 {
            attempt.error("too many redirects")
        } else if url_allowed(attempt.url().as_str()) {
            attempt.follow()
        } else {
            attempt.error("the download was redirected to an insecure (non-https) address")
        }
    });
    let mut builder = reqwest::Client::builder()
        .user_agent(concat!("PreReviseResearch/", env!("CARGO_PKG_VERSION")))
        .redirect(policy)
        .tcp_nodelay(true)
        .pool_max_idle_per_host(12)
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(60));
    if cfg!(test) && is_loopback_http(url) {
        builder = builder.no_proxy();
    }
    Ok(builder.build()?)
}

fn no_redirect_client(url: &str) -> AppResult<reqwest::Client> {
    let mut builder = reqwest::Client::builder()
        .user_agent(concat!("PreReviseResearch/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::none())
        .tcp_nodelay(true)
        .pool_max_idle_per_host(12)
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(60));
    if cfg!(test) && is_loopback_http(url) {
        builder = builder.no_proxy();
    }
    Ok(builder.build()?)
}

/// Apply the user's Hugging Face Bearer token ONLY when talking directly to `huggingface.co`
/// (or a local loopback stub during unit tests). Never leaks to CDN redirects or GitHub.
fn should_send_hf_auth(url: &str, auth_token: Option<&str>) -> bool {
    auth_token.is_some_and(|t| !t.trim().is_empty())
        && (hf_auth::is_hf_hub_url(url) || (cfg!(test) && is_loopback_http(url)))
}

/// Start offset from a `Content-Range: bytes <start>-<end>/<total>` header.
fn content_range_start(v: &str) -> Option<u64> {
    v.trim().strip_prefix("bytes")?.trim().split('-').next()?.trim().parse().ok()
}

/// Total length from a `Content-Range: bytes <start>-<end>/<total>` header.
fn content_range_total(v: &str) -> Option<u64> {
    v.trim().rsplit('/').next()?.trim().parse().ok()
}

struct ResolvedTarget {
    final_url: String,
    supports_range: bool,
}

/// Follow up to 10 redirects manually so we (a) send the user's Hugging Face token ONLY to
/// `huggingface.co` and strip it on cross-host CDN redirects, and (b) probe whether the final
/// CDN endpoint supports HTTP `Range` requests for parallel chunked downloads.
async fn resolve_download_target(
    url: &str,
    expected_size: u64,
    dest: &Path,
    auth_token: Option<&str>,
) -> AppResult<ResolvedTarget> {
    let client = no_redirect_client(url)?;
    let mut current = url.to_string();
    for _ in 0..10 {
        let mut req = client.get(&current).header(reqwest::header::RANGE, "bytes=0-0");
        if should_send_hf_auth(&current, auth_token) {
            if let Some(tok) = auth_token {
                req = req.bearer_auth(tok);
            }
        }
        let resp = req.send().await.map_err(|e| {
            AppError::msg(format!("Couldn't reach the download server for {}: {e}", file_label(dest)))
        })?;
        let status = resp.status();
        if status.is_redirection() {
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| {
                    AppError::msg(format!("Download server returned an invalid redirect for {}.", file_label(dest)))
                })?;
            let next = reqwest::Url::parse(&current)
                .and_then(|base| base.join(loc))
                .map(|u| u.to_string())
                .map_err(|e| AppError::msg(format!("Invalid redirect URL: {e}")))?;
            if !url_allowed(&next) {
                return Err(AppError::msg(
                    "the download was redirected to an insecure (non-https) address",
                ));
            }
            current = next;
            continue;
        }
        if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            return Err(AppError::msg(format!(
                "Hugging Face rate-limited {} (HTTP 429). Add your free Hugging Face Read token in Settings to download faster.",
                file_label(dest)
            )));
        }
        if (status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN)
            && should_send_hf_auth(&current, auth_token)
        {
            return Err(AppError::msg(format!(
                "Hugging Face rejected your token for {} (HTTP {}). Check or clear your token in Settings.",
                file_label(dest),
                status.as_u16()
            )));
        }
        if status == reqwest::StatusCode::PARTIAL_CONTENT {
            let total_ok = resp
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(content_range_total)
                .is_none_or(|t| t == expected_size);
            return Ok(ResolvedTarget {
                final_url: current,
                supports_range: total_ok,
            });
        }
        if status.is_success() {
            return Ok(ResolvedTarget {
                final_url: current,
                supports_range: false,
            });
        }
        return Err(AppError::msg(format!(
            "Download of {} failed (HTTP {}).",
            file_label(dest),
            status.as_u16()
        )));
    }
    Err(AppError::msg("too many redirects"))
}

/// Hash an existing partial file (blocking work off the async runtime).
async fn hash_existing(part: &Path) -> AppResult<Sha256> {
    let p = part.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || -> AppResult<Sha256> {
        let mut hasher = Sha256::new();
        let mut f = std::fs::File::open(&p)?;
        let mut buf = vec![0u8; 1 << 20];
        loop {
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        Ok(hasher)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

fn finish_rename(part: &Path, dest: &Path) -> AppResult<()> {
    if dest.exists() {
        std::fs::remove_file(dest)?;
    }
    std::fs::rename(part, dest)?;
    Ok(())
}

fn integrity_error(dest: &Path) -> AppError {
    AppError::msg(format!(
        "{} failed its integrity check (SHA-256 mismatch) and was deleted. Please download it again.",
        file_label(dest)
    ))
}

/// Download `url` to `dest`, resumable and verified:
/// - uses parallel HTTP Range chunking (`PARALLEL_WORKERS` × 8 MiB) on large files when the
///   server supports `Range`, falling back seamlessly to single-stream resumable download;
/// - writes to `dest` + ".part" (and ".part.chunks" for parallel resume);
/// - refuses to start when expected_size - already_downloaded > free disk;
/// - calls `on_progress(done, total)` at most ~10×/s;
/// - checks `cancel` between chunks ⇒ Err(AppError::Msg("cancelled")) and KEEPS the .part;
/// - on completion verifies size and SHA-256 (lowercase hex); mismatch ⇒ deletes .part, Err;
/// - then renames .part → dest.
///
/// Only `https://` URLs are accepted. Redirects are followed.
#[cfg_attr(not(test), allow(dead_code))]
pub async fn download_file(
    url: &str,
    dest: &Path,
    expected_size: u64,
    expected_sha256: &str,
    cancel: &AtomicBool,
    on_progress: &(dyn Fn(u64, u64) + Send + Sync),
) -> AppResult<()> {
    download_file_with_auth(url, dest, expected_size, expected_sha256, None, cancel, on_progress).await
}

/// Same as `download_file`, optionally attaching the user's Hugging Face Bearer token when
/// fetching from `https://huggingface.co/...`.
pub async fn download_file_with_auth(
    url: &str,
    dest: &Path,
    expected_size: u64,
    expected_sha256: &str,
    auth_token: Option<&str>,
    cancel: &AtomicBool,
    on_progress: &(dyn Fn(u64, u64) + Send + Sync),
) -> AppResult<()> {
    download_file_inner(
        url,
        dest,
        expected_size,
        expected_sha256,
        auth_token,
        PARALLEL_MIN_BYTES,
        PARALLEL_CHUNK_BYTES,
        cancel,
        on_progress,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn download_file_inner(
    url: &str,
    dest: &Path,
    expected_size: u64,
    expected_sha256: &str,
    auth_token: Option<&str>,
    parallel_min_bytes: u64,
    chunk_size: u64,
    cancel: &AtomicBool,
    on_progress: &(dyn Fn(u64, u64) + Send + Sync),
) -> AppResult<()> {
    use futures_util::StreamExt;

    if !url_allowed(url) {
        return Err(AppError::msg("Downloads must use a secure https:// address."));
    }
    let expected_sha = expected_sha256.trim().to_ascii_lowercase();
    let part = part_path(dest);
    let chunks_path = chunks_state_path(&part);
    if let Some(dir) = dest.parent() {
        std::fs::create_dir_all(dir)?;
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(AppError::msg("cancelled"));
    }

    let mut existing = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
    let has_chunk_state = chunks_path.is_file();
    if existing > expected_size {
        let _ = std::fs::remove_file(&part);
        let _ = std::fs::remove_file(&chunks_path);
        existing = 0;
    }
    if existing > 0 && existing == expected_size && !has_chunk_state {
        // Fully downloaded earlier (e.g. interrupted before the rename): just verify.
        let p = part.clone();
        let sha = tauri::async_runtime::spawn_blocking(move || sha256_file(&p))
            .await
            .map_err(|e| AppError::msg(e.to_string()))??;
        if sha == expected_sha {
            on_progress(expected_size, expected_size);
            return finish_rename(&part, dest);
        }
        std::fs::remove_file(&part)?;
        existing = 0;
    }

    let needed = expected_size.saturating_sub(existing);
    if let Some(free) = dest.parent().and_then(device::free_disk_bytes) {
        if needed > free {
            return Err(AppError::msg(format!(
                "Not enough free disk space for {}: needs about {} GB, {} GB is free.",
                file_label(dest),
                fmt_num(needed as f64 / DISK_BYTES_PER_GB),
                fmt_num(free as f64 / DISK_BYTES_PER_GB)
            )));
        }
    }

    // Engage native parallel Range downloading for large files unless resuming a legacy
    // contiguous `.part` file that has no `.chunks` manifest.
    let legacy_contiguous_resume = existing > 0 && !has_chunk_state;
    if expected_size >= parallel_min_bytes && !legacy_contiguous_resume {
        let resolved = resolve_download_target(url, expected_size, dest, auth_token).await?;
        if resolved.supports_range {
            return download_parallel(
                url,
                &resolved.final_url,
                dest,
                &part,
                &chunks_path,
                expected_size,
                &expected_sha,
                chunk_size,
                auth_token,
                cancel,
                on_progress,
            )
            .await;
        }
    }

    let client = client(url)?;
    let mut req = client.get(url);
    if should_send_hf_auth(url, auth_token) {
        if let Some(tok) = auth_token {
            req = req.bearer_auth(tok);
        }
    }
    if existing > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={existing}-"));
    }
    let resp = req.send().await.map_err(|e| {
        AppError::msg(format!("Couldn't reach the download server for {}: {e}", file_label(dest)))
    })?;
    let status = resp.status();

    let resume = if existing > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT {
        let start = resp
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(content_range_start);
        if start != Some(existing) {
            // Missing or mismatched Content-Range on HTTP 206; start over next time.
            let _ = std::fs::remove_file(&part);
            return Err(AppError::msg(format!(
                "The server couldn't resume {}. Please try again.",
                file_label(dest)
            )));
        }
        true
    } else if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        let _ = std::fs::remove_file(&part);
        return Err(AppError::msg(format!(
            "The partial download of {} didn't match the server. Please try again.",
            file_label(dest)
        )));
    } else if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(AppError::msg(format!(
            "Hugging Face rate-limited {} (HTTP 429). Add your free Hugging Face Read token in Settings to download faster.",
            file_label(dest)
        )));
    } else if status.is_success() {
        false
    } else {
        return Err(AppError::msg(format!(
            "Download of {} failed (HTTP {}).",
            file_label(dest),
            status.as_u16()
        )));
    };

    let (mut hasher, mut done) = if resume {
        (hash_existing(&part).await?, existing)
    } else {
        (Sha256::new(), 0u64)
    };
    let file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(resume)
        .truncate(!resume)
        .open(&part)?;
    let mut out = std::io::BufWriter::with_capacity(2 << 20, file);

    on_progress(done, expected_size);
    let mut last = Instant::now();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            out.flush()?;
            return Err(AppError::msg("cancelled"));
        }
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => {
                out.flush()?;
                return Err(AppError::msg(format!(
                    "The download of {} was interrupted ({e}). Download again to resume.",
                    file_label(dest)
                )));
            }
        };
        done += chunk.len() as u64;
        if done > expected_size {
            drop(out);
            let _ = std::fs::remove_file(&part);
            return Err(AppError::msg(format!(
                "{} is larger than expected and was deleted. Please try again.",
                file_label(dest)
            )));
        }
        out.write_all(&chunk)?;
        hasher.update(&chunk);
        if last.elapsed() >= PROGRESS_INTERVAL {
            on_progress(done, expected_size);
            last = Instant::now();
        }
    }
    out.flush()?;
    let file = out.into_inner().map_err(|e| AppError::Io(e.into_error()))?;
    let complete = done == expected_size;
    let sha_ok = complete && to_hex(&hasher.finalize()) == expected_sha;
    // fsync, verify and rename can take a while on big files: keep them off the async runtime.
    let (part2, dest2) = (part.clone(), dest.to_path_buf());
    tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
        file.sync_all()?;
        drop(file);
        if !complete {
            return Ok(());
        }
        if !sha_ok {
            let _ = std::fs::remove_file(&part2);
            return Err(integrity_error(&dest2));
        }
        finish_rename(&part2, &dest2)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))??;

    if !complete {
        if cancel.load(Ordering::Relaxed) {
            return Err(AppError::msg("cancelled"));
        }
        on_progress(done, expected_size);
        return Err(AppError::msg(format!(
            "The download of {} ended early. Download again to resume.",
            file_label(dest)
        )));
    }
    on_progress(done, expected_size);
    Ok(())
}

/// Native Rust `hf_transfer`-style parallel Range chunk downloader.
/// Pre-allocates `part` to `expected_size`, downloads disjoint `chunk_size` slices concurrently
/// across `PARALLEL_WORKERS` connections, records completed chunks in `chunks_path` for full
/// pause/resume, and verifies SHA-256 before atomic rename to `dest`.
#[allow(clippy::too_many_arguments)]
async fn download_parallel(
    origin_url: &str,
    initial_final_url: &str,
    dest: &Path,
    part: &Path,
    chunks_path: &Path,
    expected_size: u64,
    expected_sha: &str,
    chunk_size: u64,
    auth_token: Option<&str>,
    cancel: &AtomicBool,
    on_progress: &(dyn Fn(u64, u64) + Send + Sync),
) -> AppResult<()> {
    use futures_util::StreamExt;

    let num_chunks = expected_size.div_ceil(chunk_size) as usize;
    let existing_len = std::fs::metadata(part).map(|m| m.len()).unwrap_or(0);
    let mut completed = if existing_len == expected_size {
        load_chunk_state(chunks_path, expected_size, chunk_size).unwrap_or_default()
    } else {
        BTreeSet::new()
    };
    completed.retain(|&idx| idx < num_chunks);

    if existing_len != expected_size || !chunks_path.is_file() {
        let p = part.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            let f = std::fs::OpenOptions::new()
                .create(true)
                .truncate(true)
                .write(true)
                .open(&p)?;
            f.set_len(expected_size)?;
            Ok(())
        })
        .await
        .map_err(|e| AppError::msg(e.to_string()))??;
        save_chunk_state(chunks_path, expected_size, chunk_size, &completed);
    }

    let chunk_bounds = |idx: usize| -> (u64, u64) {
        let start = idx as u64 * chunk_size;
        let end = (start + chunk_size - 1).min(expected_size - 1);
        (start, end)
    };

    let initial_done: u64 = completed
        .iter()
        .map(|&idx| {
            let (s, e) = chunk_bounds(idx);
            e - s + 1
        })
        .sum();

    let remaining: VecDeque<usize> = (0..num_chunks).filter(|i| !completed.contains(i)).collect();
    let total_done = Arc::new(AtomicU64::new(initial_done));
    on_progress(initial_done, expected_size);

    if !remaining.is_empty() {
        let queue = Arc::new(Mutex::new(remaining));
        let completed_shared = Arc::new(Mutex::new(completed));
        let last_emit = Arc::new(Mutex::new(Instant::now()));
        let active_url = Arc::new(Mutex::new(initial_final_url.to_string()));
        let client = client(initial_final_url)?;
        let worker_count = PARALLEL_WORKERS.min(num_chunks).max(1);

        let mut futs = Vec::with_capacity(worker_count);
        for _ in 0..worker_count {
            let queue = queue.clone();
            let completed_shared = completed_shared.clone();
            let total_done = total_done.clone();
            let last_emit = last_emit.clone();
            let active_url = active_url.clone();
            let client = client.clone();
            let part = part.to_path_buf();
            let chunks_path = chunks_path.to_path_buf();
            let dest_label = file_label(dest);
            let origin = origin_url.to_string();
            let dest_buf = dest.to_path_buf();
            let auth = auth_token.map(|s| s.to_string());

            futs.push(async move {
                let mut file = std::fs::OpenOptions::new().write(true).open(&part)?;
                loop {
                    if cancel.load(Ordering::Relaxed) {
                        return Err(AppError::msg("cancelled"));
                    }
                    let idx = {
                        let mut q = queue.lock().unwrap_or_else(|e| e.into_inner());
                        q.pop_front()
                    };
                    let Some(idx) = idx else {
                        return Ok(());
                    };
                    let (start, end) = (
                        idx as u64 * chunk_size,
                        ((idx as u64 + 1) * chunk_size - 1).min(expected_size - 1),
                    );
                    let chunk_len = end - start + 1;

                    let mut attempt = 0u32;
                    loop {
                        if cancel.load(Ordering::Relaxed) {
                            return Err(AppError::msg("cancelled"));
                        }
                        let target_url = active_url.lock().unwrap_or_else(|e| e.into_inner()).clone();
                        let mut req = client
                            .get(&target_url)
                            .header(reqwest::header::RANGE, format!("bytes={start}-{end}"));
                        if should_send_hf_auth(&target_url, auth.as_deref()) {
                            if let Some(tok) = auth.as_deref() {
                                req = req.bearer_auth(tok);
                            }
                        }

                        let resp = match req.send().await {
                            Ok(r) => r,
                            Err(_) if attempt < 2 && !cancel.load(Ordering::Relaxed) => {
                                attempt += 1;
                                tokio::time::sleep(Duration::from_millis(500 * u64::from(attempt))).await;
                                continue;
                            }
                            Err(e) => {
                                return Err(AppError::msg(format!(
                                    "The download of {dest_label} was interrupted ({e}). Download again to resume."
                                )));
                            }
                        };

                        let status = resp.status();
                        if (status == reqwest::StatusCode::UNAUTHORIZED
                            || status == reqwest::StatusCode::FORBIDDEN)
                            && attempt == 0
                            && target_url != origin
                        {
                            // Presigned CDN URL may have expired during a long download: re-resolve once.
                            attempt += 1;
                            let fresh = resolve_download_target(
                                &origin,
                                expected_size,
                                &dest_buf,
                                auth.as_deref(),
                            )
                            .await?;
                            *active_url.lock().unwrap_or_else(|e| e.into_inner()) = fresh.final_url;
                            continue;
                        }
                        if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
                            return Err(AppError::msg(format!(
                                "Hugging Face rate-limited {dest_label} (HTTP 429). Add your free Hugging Face Read token in Settings to download faster."
                            )));
                        }
                        if status != reqwest::StatusCode::PARTIAL_CONTENT {
                            if attempt < 2 && status.is_server_error() && !cancel.load(Ordering::Relaxed) {
                                attempt += 1;
                                tokio::time::sleep(Duration::from_millis(500 * u64::from(attempt))).await;
                                continue;
                            }
                            return Err(AppError::msg(format!(
                                "Download of {dest_label} failed (HTTP {}).",
                                status.as_u16()
                            )));
                        }
                        let range_start = resp
                            .headers()
                            .get(reqwest::header::CONTENT_RANGE)
                            .and_then(|v| v.to_str().ok())
                            .and_then(content_range_start);
                        if range_start != Some(start) {
                            return Err(AppError::msg(format!(
                                "The server returned an unexpected byte range for {dest_label}. Please try again."
                            )));
                        }

                        file.seek(SeekFrom::Start(start))?;
                        let mut writer = std::io::BufWriter::with_capacity(256 << 10, &mut file);
                        let mut written = 0u64;
                        let mut stream = resp.bytes_stream();
                        let mut chunk_err: Option<AppError> = None;

                        while let Some(pkt) = stream.next().await {
                            if cancel.load(Ordering::Relaxed) {
                                chunk_err = Some(AppError::msg("cancelled"));
                                break;
                            }
                            let pkt = match pkt {
                                Ok(b) => b,
                                Err(e) => {
                                    chunk_err = Some(AppError::msg(format!(
                                        "The download of {dest_label} was interrupted ({e}). Download again to resume."
                                    )));
                                    break;
                                }
                            };
                            let n = pkt.len() as u64;
                            if written + n > chunk_len {
                                chunk_err = Some(AppError::msg(format!(
                                    "{dest_label} returned more bytes than requested. Please try again."
                                )));
                                break;
                            }
                            writer.write_all(&pkt)?;
                            written += n;
                            let now_done = total_done.fetch_add(n, Ordering::Relaxed) + n;
                            let mut emit = last_emit.lock().unwrap_or_else(|e| e.into_inner());
                            if emit.elapsed() >= PROGRESS_INTERVAL {
                                on_progress(now_done.min(expected_size), expected_size);
                                *emit = Instant::now();
                            }
                        }
                        let flush_res = writer.flush();
                        drop(writer);

                        if let Some(err) = chunk_err {
                            // Roll back progress for this incomplete chunk so progress stays accurate.
                            total_done.fetch_sub(written, Ordering::Relaxed);
                            if err.to_string() != "cancelled" && attempt < 2 {
                                attempt += 1;
                                tokio::time::sleep(Duration::from_millis(500 * u64::from(attempt))).await;
                                continue;
                            }
                            return Err(err);
                        }
                        flush_res?;

                        if written != chunk_len {
                            total_done.fetch_sub(written, Ordering::Relaxed);
                            if attempt < 2 && !cancel.load(Ordering::Relaxed) {
                                attempt += 1;
                                tokio::time::sleep(Duration::from_millis(500 * u64::from(attempt))).await;
                                continue;
                            }
                            return Err(AppError::msg(format!(
                                "The download of {dest_label} ended early. Download again to resume."
                            )));
                        }

                        // Record completed chunk immediately so pausing/resuming skips it.
                        {
                            let mut comp = completed_shared.lock().unwrap_or_else(|e| e.into_inner());
                            comp.insert(idx);
                            save_chunk_state(&chunks_path, expected_size, chunk_size, &comp);
                        }
                        break;
                    }
                }
            });
        }

        let results = futures_util::future::join_all(futs).await;
        if cancel.load(Ordering::Relaxed) {
            return Err(AppError::msg("cancelled"));
        }
        for r in results {
            r?;
        }
    }

    // All chunks are on disk: fsync, verify SHA-256, remove chunk manifest, atomic rename.
    let part2 = part.to_path_buf();
    let chunks2 = chunks_path.to_path_buf();
    let dest2 = dest.to_path_buf();
    let expected_sha = expected_sha.to_string();
    tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
        let f = std::fs::OpenOptions::new().write(true).open(&part2)?;
        f.sync_all()?;
        drop(f);
        let sha = sha256_file(&part2)?;
        if sha != expected_sha {
            let _ = std::fs::remove_file(&part2);
            let _ = std::fs::remove_file(&chunks2);
            return Err(integrity_error(&dest2));
        }
        let _ = std::fs::remove_file(&chunks2);
        finish_rename(&part2, &dest2)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))??;

    on_progress(expected_size, expected_size);
    Ok(())
}

/// Lowercase hex SHA-256 of a file (streamed).
pub fn sha256_file(p: &Path) -> AppResult<String> {
    let mut f = std::fs::File::open(p)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(to_hex(&hasher.finalize()))
}

fn unsafe_entry(name: &str) -> AppError {
    AppError::msg(format!(
        "The runtime archive contains an unsafe path ({name}) and was not installed."
    ))
}

/// A relative path made only of normal components (no `..`, root or drive prefix).
fn is_safe_relative(p: &Path) -> bool {
    !p.as_os_str().is_empty()
        && p.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}

/// Only plain sibling links are allowed (`libllama.dylib -> libllama.1.dylib`): the target
/// must be a single file name in the same folder (an optional leading `./` is fine). Anything
/// with `..`, a separator into another folder, or an absolute path is rejected, so a chain of
/// links can never point outside the extraction folder.
fn symlink_is_sibling(target: &Path) -> bool {
    let mut normal = target.components().filter(|c| !matches!(c, Component::CurDir));
    matches!((normal.next(), normal.next()), (Some(Component::Normal(_)), None))
}

#[cfg(unix)]
fn make_executable(p: &Path) -> AppResult<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o755))?;
    Ok(())
}

fn is_server_binary(p: &Path) -> bool {
    p.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n == "llama-server" || n == "llama-server.exe")
}

/// Extract a runtime archive into `dest_dir` (tar.gz incl. symlinks, or zip). Rejects
/// entries that escape dest_dir. On Unix, sets 0o755 on the server binary.
pub fn extract(archive: &Path, kind: ArchiveKind, dest_dir: &Path) -> AppResult<()> {
    std::fs::create_dir_all(dest_dir)?;
    let file = std::fs::File::open(archive)?;
    let mut servers: Vec<PathBuf> = Vec::new();
    match kind {
        ArchiveKind::TarGz => {
            let mut ar = tar::Archive::new(flate2::read::GzDecoder::new(file));
            // false ⇒ tar applies `mode & 0o777`: no setuid/setgid/sticky bits from the archive.
            ar.set_preserve_permissions(false);
            ar.set_overwrite(true);
            #[cfg(windows)]
            let mut deferred_links: Vec<(PathBuf, PathBuf)> = Vec::new();
            for entry in ar.entries()? {
                let mut entry = entry?;
                let rel = entry.path()?.into_owned();
                let name = rel.to_string_lossy().into_owned();
                if !is_safe_relative(&rel) {
                    return Err(unsafe_entry(&name));
                }
                let et = entry.header().entry_type();
                let mut symlink_target: Option<PathBuf> = None;
                if et.is_symlink() {
                    let target = entry.link_name()?.ok_or_else(|| unsafe_entry(&name))?;
                    if !symlink_is_sibling(&target) {
                        return Err(unsafe_entry(&name));
                    }
                    symlink_target = Some(target.into_owned());
                } else if et.is_hard_link() {
                    let target = entry.link_name()?.ok_or_else(|| unsafe_entry(&name))?;
                    if !is_safe_relative(&target) {
                        return Err(unsafe_entry(&name));
                    }
                }
                match entry.unpack_in(dest_dir) {
                    Ok(true) => {}
                    Ok(false) => return Err(unsafe_entry(&name)),
                    #[cfg(windows)]
                    Err(_) if symlink_target.is_some() => {
                        // Non-admin Windows accounts lack SeCreateSymbolicLinkPrivilege (os error 1314);
                        // materialize validated sibling links as file copies after unpacking.
                        if let Some(target) = symlink_target {
                            deferred_links.push((rel.clone(), target));
                        }
                    }
                    Err(e) => return Err(e.into()),
                }
                #[cfg(not(windows))]
                let _ = symlink_target;
                if is_server_binary(&rel) && et.is_file() {
                    servers.push(dest_dir.join(&rel));
                }
            }
            #[cfg(windows)]
            for (rel, target) in deferred_links {
                let link_path = dest_dir.join(&rel);
                if let Some(parent) = link_path.parent() {
                    let src = parent.join(&target);
                    if src.is_file() {
                        std::fs::copy(&src, &link_path)?;
                    }
                }
            }
        }
        ArchiveKind::Zip => {
            let mut zip = zip::ZipArchive::new(file)
                .map_err(|e| AppError::msg(format!("The runtime archive is damaged: {e}")))?;
            for i in 0..zip.len() {
                let mut f = zip
                    .by_index(i)
                    .map_err(|e| AppError::msg(format!("The runtime archive is damaged: {e}")))?;
                let name = f.name().map(|n| n.into_owned()).unwrap_or_default();
                let rel = f.enclosed_name().ok_or_else(|| unsafe_entry(&name))?;
                if !is_safe_relative(&rel) || f.is_symlink() {
                    return Err(unsafe_entry(&name));
                }
                let out_path = dest_dir.join(&rel);
                if f.is_dir() {
                    std::fs::create_dir_all(&out_path)?;
                    continue;
                }
                if let Some(parent) = out_path.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                let mut out = std::fs::File::create(&out_path)?;
                std::io::copy(&mut f, &mut out)?;
                #[cfg(unix)]
                if let Some(mode) = f.unix_mode() {
                    use std::os::unix::fs::PermissionsExt;
                    std::fs::set_permissions(&out_path, std::fs::Permissions::from_mode(mode & 0o777))?;
                }
                if is_server_binary(&rel) {
                    servers.push(out_path);
                }
            }
        }
    }
    #[cfg(unix)]
    for s in &servers {
        make_executable(s)?;
    }
    #[cfg(not(unix))]
    let _ = servers;
    Ok(())
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn content_range_parsing() {
        assert_eq!(content_range_start("bytes 100-199/200"), Some(100));
        assert_eq!(content_range_start("bytes */200"), None);
    }

    #[test]
    fn symlink_containment() {
        assert!(symlink_is_sibling(Path::new("libfoo.1.dylib")));
        assert!(symlink_is_sibling(Path::new("./libfoo.1.dylib")));
        assert!(!symlink_is_sibling(Path::new("../llama-b1/libfoo.1.dylib")));
        assert!(!symlink_is_sibling(Path::new("sub/libfoo.dylib")));
        assert!(!symlink_is_sibling(Path::new("../../etc/passwd")));
        assert!(!symlink_is_sibling(Path::new("/etc/passwd")));
        assert!(!symlink_is_sibling(Path::new("..")));
    }

    #[test]
    fn extracts_tar_gz_with_symlink_and_sets_exec_bit() {
        let tmp = tempfile::tempdir().unwrap();
        let archive = tmp.path().join("rt.tar.gz");
        {
            let f = std::fs::File::create(&archive).unwrap();
            let gz = flate2::write::GzEncoder::new(f, flate2::Compression::fast());
            let mut b = tar::Builder::new(gz);
            let data = b"#!/bin/sh\n";
            let mut h = tar::Header::new_gnu();
            h.set_size(data.len() as u64);
            h.set_mode(0o644);
            h.set_cksum();
            b.append_data(&mut h, "llama-b1/llama-server", &data[..]).unwrap();
            let lib = b"lib";
            let mut h = tar::Header::new_gnu();
            h.set_size(lib.len() as u64);
            h.set_mode(0o4755); // setuid must be dropped
            h.set_cksum();
            b.append_data(&mut h, "llama-b1/libggml.0.dylib", &lib[..]).unwrap();
            let mut h = tar::Header::new_gnu();
            h.set_entry_type(tar::EntryType::Symlink);
            h.set_size(0);
            h.set_mode(0o777);
            b.append_link(&mut h, "llama-b1/libggml.dylib", "libggml.0.dylib").unwrap();
            b.into_inner().unwrap().finish().unwrap();
        }
        let out = tmp.path().join("out");
        extract(&archive, ArchiveKind::TarGz, &out).unwrap();
        let server = out.join("llama-b1/llama-server");
        assert!(server.is_file());
        assert_eq!(std::fs::read(out.join("llama-b1/libggml.dylib")).unwrap(), b"lib");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&server).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o755);
            let lib_mode = std::fs::metadata(out.join("llama-b1/libggml.0.dylib")).unwrap().permissions().mode();
            assert_eq!(lib_mode & 0o7777, 0o755, "setuid/setgid/sticky bits are dropped");
        }
    }

    #[test]
    fn rejects_escaping_symlink() {
        let tmp = tempfile::tempdir().unwrap();
        let archive = tmp.path().join("bad.tar.gz");
        {
            let f = std::fs::File::create(&archive).unwrap();
            let gz = flate2::write::GzEncoder::new(f, flate2::Compression::fast());
            let mut b = tar::Builder::new(gz);
            let mut h = tar::Header::new_gnu();
            h.set_entry_type(tar::EntryType::Symlink);
            h.set_size(0);
            b.append_link(&mut h, "evil", "../../outside").unwrap();
            b.into_inner().unwrap().finish().unwrap();
        }
        let err = extract(&archive, ArchiveKind::TarGz, &tmp.path().join("out")).unwrap_err();
        assert!(err.to_string().contains("unsafe path"));
    }

    /// One-shot-per-connection HTTP stub. `honor_range` decides 206 vs 200.
    fn serve(body: Vec<u8>, honor_range: bool, conns: usize) -> String {
        use std::io::{BufRead, BufReader};
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for _ in 0..conns {
                let Ok((mut s, _)) = l.accept() else { return };
                let mut r = BufReader::new(s.try_clone().unwrap());
                let mut start = 0usize;
                loop {
                    let mut line = String::new();
                    if r.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("range: bytes=") {
                        start = v.trim().trim_end_matches('-').parse().unwrap_or(0);
                    }
                }
                let (status, slice) = if honor_range && start > 0 {
                    ("206 Partial Content", &body[start..])
                } else {
                    ("200 OK", &body[..])
                };
                let mut head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n", slice.len());
                if status.starts_with("206") {
                    head.push_str(&format!("Content-Range: bytes {start}-{}/{}\r\n", body.len() - 1, body.len()));
                }
                head.push_str("\r\n");
                let _ = s.write_all(head.as_bytes());
                let _ = s.write_all(slice);
            }
        });
        format!("http://127.0.0.1:{port}/file.bin")
    }

    #[test]
    fn downloads_full_resumes_and_restarts() {
        let body: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
        let sha = sha256_hex(&body);
        let cancel = AtomicBool::new(false);
        for honor in [true, false] {
            let tmp = tempfile::tempdir().unwrap();
            let dest = tmp.path().join("m.gguf");
            std::fs::write(part_path(&dest), &body[..50_000]).unwrap();
            let url = serve(body.clone(), honor, 1);
            let last = std::sync::Mutex::new(0u64);
            tauri::async_runtime::block_on(download_file(&url, &dest, body.len() as u64, &sha, &cancel, &|d, _| {
                *last.lock().unwrap() = d;
            }))
            .unwrap();
            assert_eq!(std::fs::read(&dest).unwrap(), body);
            assert!(!part_path(&dest).exists());
            assert_eq!(*last.lock().unwrap(), body.len() as u64);
        }
        // Wrong hash deletes the partial file.
        let tmp = tempfile::tempdir().unwrap();
        let dest = tmp.path().join("m.gguf");
        let url = serve(body.clone(), true, 1);
        let r = tauri::async_runtime::block_on(download_file(&url, &dest, body.len() as u64, &"0".repeat(64), &cancel, &|_, _| {}));
        assert!(r.unwrap_err().to_string().contains("integrity"));
        assert!(!part_path(&dest).exists() && !dest.exists());
    }

    #[test]
    fn rejects_non_https() {
        let cancel = AtomicBool::new(false);
        let tmp = tempfile::tempdir().unwrap();
        let r = tauri::async_runtime::block_on(download_file(
            "http://example.com/x",
            &tmp.path().join("x"),
            1,
            "00",
            &cancel,
            &|_, _| {},
        ));
        assert!(r.unwrap_err().to_string().contains("https"));
    }

    #[test]
    fn parallel_range_download_with_auth_and_resume() {
        use std::io::{BufRead, BufReader};
        let body: Vec<u8> = (0..260_000u32).map(|i| ((i * 31) % 251) as u8).collect();
        let sha = sha256_hex(&body);
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let saw_auth = Arc::new(AtomicBool::new(false));
        let saw_auth2 = saw_auth.clone();
        let range_hits = Arc::new(AtomicU64::new(0));
        let range_hits2 = range_hits.clone();
        let body_srv = body.clone();

        std::thread::spawn(move || {
            while let Ok((mut s, _)) = l.accept() {
                let b = body_srv.clone();
                let sa = saw_auth2.clone();
                let rh = range_hits2.clone();
                std::thread::spawn(move || {
                    let mut r = BufReader::new(s.try_clone().unwrap());
                    let mut range: Option<(usize, usize)> = None;
                    loop {
                        let mut line = String::new();
                        if r.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                            break;
                        }
                        let lower = line.to_ascii_lowercase();
                        if let Some(v) = lower.strip_prefix("range: bytes=") {
                            let mut parts = v.trim().split('-');
                            let a: usize = parts.next().and_then(|x| x.parse().ok()).unwrap_or(0);
                            let z: usize = parts
                                .next()
                                .and_then(|x| x.parse().ok())
                                .unwrap_or(b.len() - 1)
                                .min(b.len() - 1);
                            range = Some((a, z));
                        }
                        if line.trim() == "authorization: Bearer hf_user_token_xyz"
                            || line.trim() == "Authorization: Bearer hf_user_token_xyz"
                        {
                            sa.store(true, Ordering::Relaxed);
                        }
                    }
                    let (a, z) = range.unwrap_or((0, b.len() - 1));
                    rh.fetch_add(1, Ordering::Relaxed);
                    let slice = &b[a..=z];
                    let head = format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {a}-{z}/{}\r\nConnection: close\r\n\r\n",
                        slice.len(),
                        b.len()
                    );
                    let _ = s.write_all(head.as_bytes());
                    let _ = s.write_all(slice);
                });
            }
        });

        let url = format!("http://127.0.0.1:{port}/model.gguf");
        let tmp = tempfile::tempdir().unwrap();
        let dest = tmp.path().join("model.gguf");
        let cancel = AtomicBool::new(false);

        // Pre-seed chunk 0 as already completed to verify parallel resume skips it!
        let chunk_sz = 64 * 1024u64;
        let part = part_path(&dest);
        let chunks = chunks_state_path(&part);
        {
            let mut f = std::fs::File::create(&part).unwrap();
            f.set_len(body.len() as u64).unwrap();
            f.write_all(&body[..chunk_sz as usize]).unwrap();
        }
        let mut init_done = BTreeSet::new();
        init_done.insert(0usize);
        save_chunk_state(&chunks, body.len() as u64, chunk_sz, &init_done);

        let last = Mutex::new(0u64);
        tauri::async_runtime::block_on(download_file_inner(
            &url,
            &dest,
            body.len() as u64,
            &sha,
            Some("hf_user_token_xyz"),
            64 * 1024,
            chunk_sz,
            &cancel,
            &|d, _| *last.lock().unwrap() = d,
        ))
        .unwrap();

        assert_eq!(std::fs::read(&dest).unwrap(), body);
        assert!(!part.exists());
        assert!(!chunks.exists());
        assert!(saw_auth.load(Ordering::Relaxed), "expected Bearer token on request");
        // 1 probe (0-0) + 3 remaining chunks (1, 2, 3; chunk 0 skipped) = 4 requests!
        assert_eq!(range_hits.load(Ordering::Relaxed), 4);
        assert_eq!(*last.lock().unwrap(), body.len() as u64);
    }
}
