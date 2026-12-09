//! Resource ceiling (contract §5). Pure.
use super::*;

fn floor_half(x: f64) -> f64 {
    ((x * 2.0).floor() / 2.0).max(0.0)
}

/// reserve_gb = max(3.0, total_ram_gb * 0.25)
/// usable    = max(0, total_ram_gb - reserve_gb)
/// ram_gb    = floor_to_0.5(usable * f), f = Eco 0.4 | Balanced 0.65 | Performance 1.0
/// threads   = max(1, p/4) | max(1, p/2) | max(1, p-1)   (p = physical cores, integer division)
/// gpu       = false | gpu.kind ∈ {AppleMetal, Discrete} | same as Balanced
/// disk_gb   = max(0, min(free_disk_gb - 5.0, cap)), cap = 4 | 8 | 20, floored to 0.5
/// is_maximum = mode == Performance; warning only when is_maximum:
///   "Your computer may slow down while Paper Intelligence works. {reserve} GB of memory stays reserved for other apps."
pub fn propose(profile: &DeviceProfile, mode: CeilingMode) -> CeilingProposal {
    let total = profile.total_ram_gb.max(0.0);
    // On 8+ GB systems keep at least max(3 GB, 25%) for the OS. On 4 GB systems (often
    // reporting 3.5–3.9 GB usable after integrated GPU carve-out), reserve 1.75–2.75 GB
    // so Balanced mode still gets 1 GB for the 0.6B starter model without starving the OS.
    let reserve_gb = if total >= 8.0 {
        (total * 0.25).max(3.0)
    } else if total >= 3.0 {
        ((total * 0.45 * 4.0).round() / 4.0).clamp(1.75, 3.0)
    } else {
        3.0
    };
    let usable = (total - reserve_gb).max(0.0);
    let p = profile.physical_cores;
    let strong_gpu = match profile.device_class {
        DeviceClass::MacIntel | DeviceClass::Unsupported => false,
        _ => matches!(profile.gpu.kind, GpuKind::AppleMetal | GpuKind::Discrete),
    };
    let (f, threads, gpu, cap) = match mode {
        CeilingMode::Eco => (0.4, (p / 4).max(1), false, 4.0),
        CeilingMode::Balanced => (0.65, (p / 2).max(1), strong_gpu, 8.0),
        CeilingMode::Performance => (1.0, p.saturating_sub(1).max(1), strong_gpu, 20.0),
    };
    let disk_gb = floor_half((profile.free_disk_gb - 5.0).min(cap).max(0.0));
    let is_maximum = mode == CeilingMode::Performance;
    let warning = is_maximum.then(|| {
        format!(
            "Your computer may slow down while Paper Intelligence works. {} GB of memory stays reserved for other apps.",
            fmt_num(reserve_gb)
        )
    });
    CeilingProposal {
        ceiling: Ceiling { ram_gb: floor_half(usable * f), threads, gpu, disk_gb, mode },
        reserve_gb,
        is_maximum,
        warning,
    }
}

/// Ok when every field of `c` is <= `max` (ram, threads, disk numerically; gpu may only
/// go true→false). Err(AppError::Msg) naming the first field that exceeds, e.g.
/// "RAM 8 GB is above the setup maximum of 6 GB".
pub fn validate_within(c: &Ceiling, max: &Ceiling) -> AppResult<()> {
    if !c.ram_gb.is_finite() || !c.disk_gb.is_finite() || c.ram_gb < 0.0 || c.disk_gb < 0.0 {
        return Err(AppError::msg("The ceiling has an invalid RAM or disk value."));
    }
    if c.ram_gb > max.ram_gb {
        return Err(AppError::msg(format!(
            "RAM {} GB is above the setup maximum of {} GB",
            fmt_num(c.ram_gb),
            fmt_num(max.ram_gb)
        )));
    }
    if c.threads > max.threads {
        return Err(AppError::msg(format!(
            "Threads {} is above the setup maximum of {}",
            c.threads, max.threads
        )));
    }
    if c.gpu && !max.gpu {
        return Err(AppError::msg(
            "GPU use is above the setup maximum (GPU was turned off at setup)",
        ));
    }
    if c.disk_gb > max.disk_gb {
        return Err(AppError::msg(format!(
            "Disk {} GB is above the setup maximum of {} GB",
            fmt_num(c.disk_gb),
            fmt_num(max.disk_gb)
        )));
    }
    Ok(())
}

/// "Reset to safe defaults": propose(profile, Eco).ceiling, then each field clamped to `max`.
pub fn safe_defaults(profile: &DeviceProfile, max: &Ceiling) -> Ceiling {
    let eco = propose(profile, CeilingMode::Eco).ceiling;
    Ceiling {
        ram_gb: eco.ram_gb.min(max.ram_gb),
        threads: eco.threads.min(max.threads),
        gpu: eco.gpu && max.gpu,
        disk_gb: eco.disk_gb.min(max.disk_gb),
        mode: CeilingMode::Eco,
    }
}
