//! M10 Paper Intelligence — opt-in, local-only assistant (contract: docs/contracts/m10-paper-intelligence.md).
//!
//! Phase 1 (this module today): device analysis, resource ceiling, bundled catalog + picker,
//! verified downloads (models and the llama.cpp runtime), single-pass calibration, status.
//!
//! The function signatures in the submodules are the frozen Phase 1 contract (§16). Pure
//! functions take all inputs as arguments so they can be tested without hardware, network
//! or a model. `service` holds the app-side orchestration used by `assistant_commands.rs`.

pub mod types;
#[cfg(test)]
mod qa_tests;
#[cfg(test)]
mod tests;

pub mod calibrate;
pub mod catalog;
pub mod ceiling;
pub mod device;
pub mod download;
pub mod hf_auth;
pub mod index;
pub mod paths;
pub mod prompt;
pub mod provider;
pub mod quality;
pub mod retrieve;
pub mod runtime;
pub mod service;
pub mod verifier;

#[allow(unused_imports)] // re-exported to the submodules (and tests) through `use super::*`
use crate::error::{AppError, AppResult};
#[allow(unused_imports)]
use std::path::{Path, PathBuf};
#[allow(unused_imports)]
use types::*;

/// Version of the strict answer policy (§6). Bumped whenever the policy text changes.
pub const POLICY_VERSION: &str = "pi-policy-1";

/// Tiny starter generator automatically fetched in the background on first launch so even
/// 4 GB RAM devices have a ready local model without inflating the installer bundle.
pub const STARTER_MODEL_ID: &str = "qwen3-0.6b-q4km";

/// Minimum generation speed for a model to count as supported after calibration.
pub const MIN_TOKENS_PER_SECOND: f64 = 2.0;

/// Bytes per GB for RAM figures (binary GB / GiB, matching how RAM is sold). §16.5.
pub(crate) const BYTES_PER_GB: f64 = 1024.0 * 1024.0 * 1024.0;

/// Bytes per GB for disk and file sizes (decimal GB, matching how disks are sold). §16.5.
pub(crate) const DISK_BYTES_PER_GB: f64 = 1e9;

/// At most one decimal, trailing ".0" dropped: 6.0 ⇒ "6", 3.5 ⇒ "3.5".
pub(crate) fn fmt_num(n: f64) -> String {
    let s = format!("{:.1}", n);
    match s.strip_suffix(".0") {
        Some(t) => t.to_string(),
        None => s,
    }
}

/// Lowercase hex of a byte slice.
pub(crate) fn to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0x0f) as usize] as char);
    }
    s
}

/// Hex SHA-256 of a byte slice.
pub(crate) fn sha256_hex(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    to_hex(&Sha256::digest(data))
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn fmt_num_drops_trailing_zero() {
        assert_eq!(fmt_num(6.0), "6");
        assert_eq!(fmt_num(3.5), "3.5");
        assert_eq!(fmt_num(0.0), "0");
        assert_eq!(fmt_num(123.46), "123.5");
    }

    #[test]
    fn sha256_hex_known_value() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
