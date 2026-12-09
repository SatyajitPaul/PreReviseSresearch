//! Single-pass calibration through a short-lived llama-server process (contract §3 step 6).
use super::*;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Time allowed for llama-server to load the model and answer `/health` with 200.
/// Generous so cold loads of 5–9 GB models from slower disks do not time out falsely.
pub const HEALTH_TIMEOUT: Duration = Duration::from_secs(120);
/// Time allowed for the measured `/completion` request.
pub const COMPLETION_TIMEOUT: Duration = Duration::from_secs(300);
/// Tokens generated during the measurement.
pub const N_PREDICT: u32 = 64;

/// Fixed ~200-token prompt used for every calibration run.
pub const PROMPT: &str = "You are helping a graduate student understand a research paper. \
The paper studies how small changes in experimental design affect the reproducibility of \
results across laboratories. The authors collected data from twelve independent groups that \
each repeated the same protocol, then compared effect sizes, confidence intervals and the \
reported significance levels. They found that differences in sample preparation, the choice \
of statistical test and the handling of outliers explained most of the variation between \
groups, while the instruments themselves mattered much less than expected. The discussion \
section argues that journals should require pre-registered analysis plans, shared raw data \
and a short description of every deviation from the original protocol. The limitations \
section notes that all groups were in the same field, that the study lasted only one year, \
and that the authors could not test every possible source of variation. \
In two or three sentences, summarize the main finding of this paper for a reader who has \
not seen it before:";

/// What one calibration run measured.
#[derive(Debug, Clone, PartialEq)]
pub struct Measurement {
    pub tokens_per_second: f64,
    pub prompt_tokens_per_second: f64,
    pub peak_ram_gb: f64,
}

/// Holds the running llama-server so it is killed on every exit path (error, timeout,
/// cancel, app shutdown). The slot is shared with `service::AssistantRuntime` so
/// `assistant_disable` and app exit can kill it too.
pub struct ServerGuard {
    slot: Arc<Mutex<Option<Child>>>,
}

impl ServerGuard {
    pub fn new(slot: Arc<Mutex<Option<Child>>>, child: Child) -> Self {
        kill_slot(&slot);
        *slot.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
        ServerGuard { slot }
    }

    /// Whether the process exited on its own (crash, bad flags, out of memory).
    fn exited(&self) -> Option<String> {
        let mut g = self.slot.lock().unwrap_or_else(|e| e.into_inner());
        match g.as_mut().map(|c| c.try_wait()) {
            Some(Ok(Some(status))) => Some(status.to_string()),
            None => Some("stopped".into()),
            _ => None,
        }
    }
}

impl Drop for ServerGuard {
    fn drop(&mut self) {
        kill_slot(&self.slot);
    }
}

/// Kill and reap the process in `slot`, if any.
pub fn kill_slot(slot: &Mutex<Option<Child>>) {
    let child = slot.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some(mut c) = child {
        let _ = c.kill();
        let _ = c.wait();
    }
}

/// A free TCP port on 127.0.0.1 (bind to port 0, read it back, release it).
pub fn free_port() -> AppResult<u16> {
    let l = std::net::TcpListener::bind("127.0.0.1:0")?;
    Ok(l.local_addr()?.port())
}

/// A random-enough per-run API key: sha256 of time, pid and a stack address.
pub fn random_api_key() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let marker = 0u8;
    let seed = format!("{nanos}|{}|{:p}|{:?}", std::process::id(), &marker, Instant::now());
    sha256_hex(seed.as_bytes())
}

/// Read `timings.predicted_per_second` and `timings.prompt_per_second` from a `/completion` reply.
pub fn parse_timings(v: &serde_json::Value) -> AppResult<(f64, f64)> {
    let t = v
        .get("timings")
        .ok_or_else(|| AppError::msg("The model server's reply had no timing information."))?;
    let gen = t
        .get("predicted_per_second")
        .and_then(|x| x.as_f64())
        .ok_or_else(|| AppError::msg("The model server's reply had no generation speed."))?;
    let prompt = t.get("prompt_per_second").and_then(|x| x.as_f64()).unwrap_or(0.0);
    Ok((gen, prompt))
}

fn rss_gb(sys: &mut sysinfo::System, pid: sysinfo::Pid) -> Option<f64> {
    sys.refresh_processes_specifics(
        sysinfo::ProcessesToUpdate::Some(&[pid]),
        true,
        sysinfo::ProcessRefreshKind::nothing().with_memory(),
    );
    sys.process(pid).map(|p| p.memory() as f64 / BYTES_PER_GB)
}

fn cancelled() -> AppError {
    AppError::msg("cancelled")
}

/// Spawn llama-server, wait for health, run one measured completion and kill the server.
pub async fn run(
    server: &Path,
    model_path: &Path,
    plan: &RuntimePlan,
    slot: Arc<Mutex<Option<Child>>>,
    cancel: &AtomicBool,
) -> AppResult<Measurement> {
    let port = free_port()?;
    let key = random_api_key();
    let mut cmd = Command::new(server);
    cmd.args(runtime::server_args(model_path, plan, port, &key, false))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    if let Some(dir) = server.parent() {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW (0x0800_0000) | BELOW_NORMAL_PRIORITY_CLASS (0x0000_4000)
        // keeps Windows UI and other apps responsive during loading and generation.
        cmd.creation_flags(0x0800_0000 | 0x0000_4000);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        extern "C" {
            fn setpriority(which: i32, who: u32, prio: i32) -> i32;
        }
        // Lower scheduling priority (nice +10) on macOS/Linux so UI and other apps stay smooth.
        unsafe {
            cmd.pre_exec(|| {
                let _ = setpriority(0, 0, 10);
                Ok(())
            });
        }
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::msg(format!("Couldn't start the Paper Intelligence runtime: {e}")))?;
    let stderr_tail: Arc<Mutex<std::collections::VecDeque<String>>> =
        Arc::new(Mutex::new(std::collections::VecDeque::with_capacity(10)));
    let mut stderr_handle: Option<std::thread::JoinHandle<()>> = child.stderr.take().map(|stderr| {
        let tail = stderr_tail.clone();
        std::thread::spawn(move || {
            use std::io::{BufRead, BufReader};
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let mut g = tail.lock().unwrap_or_else(|e| e.into_inner());
                if g.len() >= 10 {
                    g.pop_front();
                }
                g.push_back(trimmed.chars().take(240).collect());
            }
        })
    });
    let collect_stderr = |handle: &mut Option<std::thread::JoinHandle<()>>| -> String {
        if let Some(h) = handle.take() {
            let _ = h.join();
        }
        let g = stderr_tail.lock().unwrap_or_else(|e| e.into_inner());
        g.iter().cloned().collect::<Vec<_>>().join(" | ")
    };
    let pid = sysinfo::Pid::from_u32(child.id());
    let guard = ServerGuard::new(slot, child);

    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(10))
        .build()?;
    let base = format!("http://127.0.0.1:{port}");

    // 1. Wait for /health == 200 (503 while loading the model).
    let started = Instant::now();
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(cancelled());
        }
        if let Some(status) = guard.exited() {
            drop(guard);
            let detail = collect_stderr(&mut stderr_handle);
            let suffix = if detail.is_empty() { String::new() } else { format!(" ({detail})") };
            return Err(AppError::msg(format!(
                "The Paper Intelligence runtime stopped while loading the model ({status}){suffix}. \
                 The model may not fit in memory with the current ceiling."
            )));
        }
        if started.elapsed() > HEALTH_TIMEOUT {
            return Err(AppError::msg(
                "The model took longer than 2 minutes to load, so calibration was stopped.",
            ));
        }
        let ok = client
            .get(format!("{base}/health"))
            .bearer_auth(&key)
            .send()
            .await
            .map(|r| r.status().is_success())
            .unwrap_or(false);
        if ok {
            break;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }

    // 2. One measured completion while sampling the server's resident memory.
    let mut sys = sysinfo::System::new()
        .map_err(|e| AppError::msg(format!("Couldn't read memory usage: {e}")))?;
    let mut peak = rss_gb(&mut sys, pid).unwrap_or(0.0);
    let long_client = reqwest::Client::builder().no_proxy().timeout(COMPLETION_TIMEOUT).build()?;
    let body = serde_json::json!({
        "prompt": PROMPT,
        "n_predict": N_PREDICT,
        "temperature": 0.0,
        "cache_prompt": false,
    });
    let request = long_client
        .post(format!("{base}/completion"))
        .bearer_auth(&key)
        .json(&body)
        .send();
    tokio::pin!(request);
    let resp = loop {
        tokio::select! {
            r = &mut request => break r,
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if let Some(gb) = rss_gb(&mut sys, pid) {
                    peak = peak.max(gb);
                }
                if cancel.load(Ordering::Relaxed) {
                    return Err(cancelled());
                }
                if let Some(status) = guard.exited() {
                    drop(guard);
                    let detail = collect_stderr(&mut stderr_handle);
                    let suffix = if detail.is_empty() { String::new() } else { format!(" ({detail})") };
                    return Err(AppError::msg(format!(
                        "The Paper Intelligence runtime stopped during calibration ({status}){suffix}. \
                         The model may not fit in memory with the current ceiling."
                    )));
                }
            }
        }
    };
    let resp = resp.map_err(|e| AppError::msg(format!("Calibration request failed: {e}")))?;
    if !resp.status().is_success() {
        return Err(AppError::msg(format!(
            "The model server rejected the calibration request (HTTP {}).",
            resp.status().as_u16()
        )));
    }
    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| AppError::msg(format!("The model server sent an unreadable reply: {e}")))?;
    if let Some(gb) = rss_gb(&mut sys, pid) {
        peak = peak.max(gb);
    }
    let (tps, ptps) = parse_timings(&json)?;
    drop(guard);
    Ok(Measurement {
        tokens_per_second: tps,
        prompt_tokens_per_second: ptps,
        peak_ram_gb: (peak * 100.0).round() / 100.0,
    })
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn parses_llama_server_timings() {
        let v = serde_json::json!({
            "content": "x",
            "timings": { "predicted_per_second": 23.5, "prompt_per_second": 410.2 }
        });
        assert_eq!(parse_timings(&v).unwrap(), (23.5, 410.2));
        assert!(parse_timings(&serde_json::json!({})).is_err());
    }

    #[test]
    fn api_keys_differ_and_ports_are_free() {
        assert_ne!(random_api_key(), random_api_key());
        assert_eq!(random_api_key().len(), 64);
        assert!(free_port().unwrap() > 0);
    }

    #[test]
    fn prompt_is_roughly_200_tokens() {
        let words = PROMPT.split_whitespace().count();
        assert!((120..=220).contains(&words), "{words} words");
    }
}
