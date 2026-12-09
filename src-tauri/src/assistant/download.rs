//! Verified, resumable downloads and runtime archive extraction (contract §3 step 5).
use super::*;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::Component;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Minimum interval between two `on_progress` calls (~10×/s).
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);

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
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(60));
    if cfg!(test) && is_loopback_http(url) {
        builder = builder.no_proxy();
    }
    Ok(builder.build()?)
}

/// Start offset from a `Content-Range: bytes <start>-<end>/<total>` header.
fn content_range_start(v: &str) -> Option<u64> {
    v.trim().strip_prefix("bytes")?.trim().split('-').next()?.trim().parse().ok()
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
/// - writes to `dest` + ".part"; if it exists, resumes with `Range: bytes=<len>-`
///   (a 200 reply instead of 206 restarts from 0);
/// - refuses to start when expected_size - already_downloaded > free disk;
/// - calls `on_progress(done, total)` at most ~10×/s;
/// - checks `cancel` between chunks ⇒ Err(AppError::Msg("cancelled")) and KEEPS the .part;
/// - on completion verifies size and SHA-256 (lowercase hex); mismatch ⇒ deletes .part, Err;
/// - then renames .part → dest.
///
/// Only `https://` URLs are accepted. Redirects are followed.
pub async fn download_file(
    url: &str,
    dest: &Path,
    expected_size: u64,
    expected_sha256: &str,
    cancel: &AtomicBool,
    on_progress: &(dyn Fn(u64, u64) + Send + Sync),
) -> AppResult<()> {
    use futures_util::StreamExt;

    if !url_allowed(url) {
        return Err(AppError::msg("Downloads must use a secure https:// address."));
    }
    let expected_sha = expected_sha256.trim().to_ascii_lowercase();
    let part = part_path(dest);
    if let Some(dir) = dest.parent() {
        std::fs::create_dir_all(dir)?;
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(AppError::msg("cancelled"));
    }

    let mut existing = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
    if existing > expected_size {
        std::fs::remove_file(&part)?;
        existing = 0;
    }
    if existing > 0 && existing == expected_size {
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

    let needed = expected_size - existing;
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

    let client = client(url)?;
    let mut req = client.get(url);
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
        if start.is_some_and(|s| s != existing) {
            // The server resumed from somewhere else; start over next time.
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
    let mut out = std::io::BufWriter::with_capacity(1 << 20, file);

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
}
