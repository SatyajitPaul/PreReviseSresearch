//! Bundled model catalog and picker (contract §4). Pure except `load_bundled`.
use super::*;

const BUNDLED: &str = include_str!("catalog.json");

/// Parse `catalog.json` embedded with include_str!. Err if malformed.
pub fn load_bundled() -> AppResult<Catalog> {
    serde_json::from_str(BUNDLED)
        .map_err(|e| AppError::msg(format!("The bundled model catalog is damaged: {e}")))
}

/// Runtime whose platform == "{os}-{arch}" (e.g. "macos-aarch64"), if any.
pub fn runtime_for<'a>(c: &'a Catalog, os: &str, arch: &str) -> Option<&'a CatalogRuntime> {
    let platform = format!("{os}-{arch}");
    c.runtimes.iter().find(|r| r.platform == platform)
}

/// Whether `m` may be downloaded/used under `ceiling` on `profile`. Checks in order,
/// returning the first failure as the exact reason:
/// 1. device_class Unsupported ⇒ "Paper Intelligence isn't available on this platform yet."
/// 2. requirements.ram_gb > ceiling.ram_gb ⇒ "Needs about {ram} GB RAM; your ceiling is {ceiling} GB."
/// 3. requirements.vram_gb is Some and (!ceiling.gpu or vram unknown/too small) ⇒ "Needs a GPU with enough free memory."
/// 4. requirements.disk_gb > ceiling.disk_gb ⇒ "Needs about {disk} GB disk; your ceiling is {ceiling} GB."
/// 5. requirements.disk_gb > profile.free_disk_gb ⇒ "Needs about {disk} GB free disk; {free} GB is free."
///
/// Numbers formatted with at most one decimal, trailing ".0" dropped (6.0 ⇒ "6", 3.5 ⇒ "3.5").
pub fn support(m: &CatalogModel, ceiling: &Ceiling, profile: &DeviceProfile) -> ModelSupport {
    let r = &m.requirements;
    let reason = if profile.device_class == DeviceClass::Unsupported {
        Some("Paper Intelligence isn't available on this platform yet.".to_string())
    } else if r.ram_gb > ceiling.ram_gb {
        Some(format!(
            "Needs about {} GB RAM; your ceiling is {} GB.",
            fmt_num(r.ram_gb),
            fmt_num(ceiling.ram_gb)
        ))
    } else if r
        .vram_gb
        .is_some_and(|need| !ceiling.gpu || profile.gpu.vram_gb.is_none_or(|have| have < need))
    {
        Some("Needs a GPU with enough free memory.".to_string())
    } else if r.disk_gb > ceiling.disk_gb {
        Some(format!(
            "Needs about {} GB disk; your ceiling is {} GB.",
            fmt_num(r.disk_gb),
            fmt_num(ceiling.disk_gb)
        ))
    } else if r.disk_gb > profile.free_disk_gb {
        Some(format!(
            "Needs about {} GB free disk; {} GB is free.",
            fmt_num(r.disk_gb),
            fmt_num(profile.free_disk_gb)
        ))
    } else {
        None
    };
    ModelSupport { supported: reason.is_none(), reason }
}

/// `support` for a model whose files are already on disk: free disk no longer matters.
pub(crate) fn support_installed(m: &CatalogModel, ceiling: &Ceiling, profile: &DeviceProfile) -> ModelSupport {
    let mut p = profile.clone();
    p.free_disk_gb = f64::INFINITY;
    support(m, ceiling, &p)
}

/// True when every file of `m` is in `installed_files`.
pub(crate) fn is_installed(m: &CatalogModel, installed_files: &[String]) -> bool {
    !m.files.is_empty() && m.files.iter().all(|f| installed_files.iter().any(|i| i == &f.file_name))
}

fn missing_bytes(m: &CatalogModel, installed_files: &[String]) -> u64 {
    m.files
        .iter()
        .filter(|f| !installed_files.iter().any(|i| i == &f.file_name))
        .map(|f| f.size_bytes)
        .sum()
}

fn range_for(s: &SpeedEstimates, class: DeviceClass) -> Option<&SpeedRange> {
    match class {
        DeviceClass::AppleSilicon => s.apple_silicon.as_ref(),
        DeviceClass::WindowsGpu => s.windows_gpu.as_ref(),
        DeviceClass::WindowsCpu => s.windows_cpu.as_ref(),
        DeviceClass::Unsupported => None,
    }
}

/// Build the picker list (see `ModelList` docs for ordering and recommended_id).
/// `installed_files` = file names present (and verified) in models_dir; `runtime_installed`
/// and the default embedder's presence feed `download_bytes`. `calibration` replaces the
/// speed estimate of its model with a measured one.
pub fn model_list(
    c: &Catalog,
    ceiling: &Ceiling,
    profile: &DeviceProfile,
    installed_files: &[String],
    runtime_installed: bool,
    calibration: Option<&Calibration>,
) -> ModelList {
    let class = profile.device_class;
    let runtime_bytes = if runtime_installed || class == DeviceClass::Unsupported {
        0
    } else {
        runtime_for(c, &profile.os, &profile.arch).map_or(0, |r| r.size_bytes)
    };
    let embedder = c.models.iter().find(|m| m.id == c.default_embedder_id);

    let mut ordered: Vec<&CatalogModel> = c.models.iter().collect();
    ordered.sort_by(|a, b| {
        let role_rank = |m: &CatalogModel| match m.role {
            ModelRole::Generator => 0,
            ModelRole::Embedder => 1,
        };
        role_rank(a)
            .cmp(&role_rank(b))
            .then(a.quality.params_b.total_cmp(&b.quality.params_b))
    });

    let supports: Vec<(&CatalogModel, ModelSupport, bool)> = ordered
        .iter()
        .map(|m| {
            let installed = is_installed(m, installed_files);
            let s = if installed {
                support_installed(m, ceiling, profile)
            } else {
                support(m, ceiling, profile)
            };
            (*m, s, installed)
        })
        .collect();

    let supported_gens = || {
        supports
            .iter()
            .filter(|(m, s, _)| m.role == ModelRole::Generator && s.supported)
            .map(|(m, _, _)| *m)
    };
    let recommended_id = supported_gens()
        .find(|m| m.recommended)
        .or_else(|| supported_gens().max_by(|a, b| a.quality.params_b.total_cmp(&b.quality.params_b)))
        .map(|m| m.id.clone());

    let models = supports
        .into_iter()
        .map(|(m, support, installed)| {
            let embedder_bytes = match embedder {
                Some(e) if e.id != m.id => missing_bytes(e, installed_files),
                _ => 0,
            };
            let speed = match calibration.filter(|cal| cal.model_id == m.id) {
                Some(cal) => Some(SpeedEstimate {
                    min_tps: cal.tokens_per_second,
                    max_tps: cal.tokens_per_second,
                    measured: true,
                }),
                None => range_for(&m.speed_estimates, class).map(|r| SpeedEstimate {
                    min_tps: r.min_tps,
                    max_tps: r.max_tps,
                    measured: false,
                }),
            };
            ModelCard {
                id: m.id.clone(),
                name: m.name.clone(),
                role: m.role,
                capabilities: m.capabilities.clone(),
                license: m.license.clone(),
                official_source: m.official_source.clone(),
                size_bytes: m.files.iter().map(|f| f.size_bytes).sum(),
                download_bytes: missing_bytes(m, installed_files) + runtime_bytes + embedder_bytes,
                requirements: m.requirements.clone(),
                quality: quality::estimate(&m.quality, &c.quality_rubric),
                speed,
                // Upper end of the range: a conservative "about this long" for one paper.
                index_seconds_estimate: m
                    .index_seconds_estimate
                    .as_ref()
                    .and_then(|s| range_for(s, class))
                    .map(|r| r.max_tps),
                support,
                installed,
                recommended: recommended_id.as_deref() == Some(m.id.as_str()),
            }
        })
        .collect();

    ModelList {
        catalog_version: c.catalog_version.clone(),
        device_class: class,
        recommended_id,
        models,
    }
}

/// Largest supported generator strictly smaller (by params_b) than `model_id`.
pub fn next_smaller_supported(
    c: &Catalog,
    model_id: &str,
    ceiling: &Ceiling,
    profile: &DeviceProfile,
) -> Option<String> {
    let target = c.models.iter().find(|m| m.id == model_id)?.quality.params_b;
    c.models
        .iter()
        .filter(|m| m.role == ModelRole::Generator && m.quality.params_b < target)
        .filter(|m| support(m, ceiling, profile).supported)
        .max_by(|a, b| a.quality.params_b.total_cmp(&b.quality.params_b))
        .map(|m| m.id.clone())
}
