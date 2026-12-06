//! Offline LaTeX package cache inspection and pre-warming for Tectonic.

use crate::error::AppResult;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const WARM_PACKAGES: &[&str] = &[
    "amsmath",
    "amssymb",
    "graphicx",
    "booktabs",
    "hyperref",
    "xcolor",
    "ulem",
    "natbib",
    "microtype",
    "multirow",
    "array",
    "enumitem",
    "url",
];

const WARM_TEX: &str = r"\documentclass[11pt]{article}
\usepackage{amsmath}
\usepackage{amssymb}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{xcolor}
\usepackage[normalem]{ulem}
\usepackage{natbib}
\usepackage{microtype}
\usepackage{multirow}
\usepackage{array}
\usepackage{enumitem}
\usepackage{url}
\usepackage{hyperref}
\begin{document}
\section{Cache Warmup}
Equation: $E = mc^2 \in \mathbb{R}$.
\begin{itemize}[noitemsep]
  \item \textcolor{blue}{\uwave{Added}} and \textcolor{red}{\sout{removed}}.
  \item Link: \url{https://example.org}
\end{itemize}
\begin{tabular}{ll}
\toprule
A & B \\
\midrule
\multirow{1}{*}{1} & 2 \\
\bottomrule
\end{tabular}
\end{document}
";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TexCacheStatus {
    pub tectonic_available: bool,
    pub cache_dir: Option<String>,
    pub cache_size_bytes: u64,
    pub file_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TexCacheWarmResult {
    pub success: bool,
    pub duration_ms: u64,
    pub packages_warmed: usize,
    pub output: String,
}

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn create(prefix: &str) -> AppResult<Self> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("{prefix}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir)?;
        Ok(Self { path: dir })
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

/// Inspect Tectonic availability and the on-disk size/file count of its offline package cache.
pub fn cache_status() -> TexCacheStatus {
    let tectonic_available = super::compile::tectonic_path().is_some();
    let cache_path = dirs::cache_dir().map(|d| d.join("Tectonic"));
    let (cache_size_bytes, file_count) = match cache_path.as_deref() {
        Some(dir) => dir_stats(dir),
        None => (0, 0),
    };
    TexCacheStatus {
        tectonic_available,
        cache_dir: cache_path.map(|p| p.to_string_lossy().into_owned()),
        cache_size_bytes,
        file_count,
    }
}

/// Pre-warm Tectonic's local cache by compiling a minimal document loading common
/// academic LaTeX packages in an isolated temporary directory.
pub fn warm_offline_cache() -> AppResult<TexCacheWarmResult> {
    let temp = TempDirGuard::create("prr-tex-warm")?;
    fs::write(temp.path.join("warm.tex"), WARM_TEX)?;

    let compiled = crate::projects::compile::compile(&temp.path, "warm.tex", false, |_| {})?;
    Ok(TexCacheWarmResult {
        success: compiled.success,
        duration_ms: compiled.duration_ms,
        packages_warmed: if compiled.success {
            WARM_PACKAGES.len()
        } else {
            0
        },
        output: compiled.output,
    })
}

fn dir_stats(dir: &Path) -> (u64, usize) {
    if !dir.is_dir() {
        return (0, 0);
    }
    let mut total_bytes = 0u64;
    let mut total_files = 0usize;
    let mut stack = vec![dir.to_path_buf()];

    while let Some(curr) = stack.pop() {
        let Ok(entries) = fs::read_dir(&curr) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                stack.push(entry.path());
            } else if meta.is_file() {
                total_bytes = total_bytes.saturating_add(meta.len());
                total_files += 1;
            }
        }
    }

    (total_bytes, total_files)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_recursive_cache_dir_size_and_file_count() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();

        assert_eq!(dir_stats(&root.join("does-not-exist")), (0, 0));
        assert_eq!(dir_stats(root), (0, 0));

        fs::create_dir_all(root.join("files/nested")).unwrap();
        fs::write(root.join("a.bin"), vec![0u8; 120]).unwrap();
        fs::write(root.join("files/b.bin"), vec![1u8; 340]).unwrap();
        fs::write(root.join("files/nested/c.bin"), vec![2u8; 40]).unwrap();

        let (bytes, files) = dir_stats(root);
        assert_eq!(bytes, 500);
        assert_eq!(files, 3);
    }

    #[test]
    fn cache_status_returns_sane_metadata() {
        let status = cache_status();
        if status.cache_dir.is_none() {
            assert_eq!(status.cache_size_bytes, 0);
            assert_eq!(status.file_count, 0);
        }
        assert_eq!(WARM_PACKAGES.len(), 13);
    }
}
